import type { HarnessClientFrame, HarnessSessionHistoryPage } from '@dsh-remote/client-core'
import { RemoteGatewayError } from '@dsh-remote/client-core'
import {
  ApiError,
  classifyDeviceRecovery,
  hostDetail,
  hostPresence,
  listHosts,
  login as apiLogin,
  refreshDevice,
  registerClientDevice,
  revokeSelf,
  CLIENT_VERSION,
} from './api'
import {
  attachmentBase64,
  attachmentReference,
  chatImagePreviewUrl,
  type DraftAttachment,
} from './attachments'
import {
  applyApprovalRequest,
  applyApprovalResolved,
  applyEvent,
  applyQuestionRequest,
  applyQuestionResolved,
  appendLocalUser,
  foldHistory,
  type RawEvent,
  type RawHistoryEntry,
} from './chat-reducer'
import { DeckConnection, type ConnectionDiagnostics } from './connection'
import {
  clearDevice,
  clearLastHost,
  clearSession,
  createDeviceIdentity,
  loadDevice,
  loadLastHost,
  loadSession,
  loadTheme,
  saveDevice,
  saveLastHost,
  saveSession,
  saveTheme,
  suggestDeviceName,
} from './identity'
import type {
  ChatApproval,
  ChatImage,
  ChatItem,
  ChatQuestion,
  DeckDevice,
  DeckSession,
  DeckState,
  HostDetail,
  HostSummary,
  ModelCatalog,
  Notice,
  RemoteSession,
  WorkspaceView,
} from './types'

type Listener = () => void

const PIN_KEY = 'deck.pinned.v1'
const ACTIVE_SESSION_KEY = 'deck.activeSession.v1'
/** Upper bound for resume-driven reconnection, matching the native clients. */
const RECONNECT_CAP_MS = 30_000

export class DeckEngine {
  private listeners = new Set<Listener>()
  private connection?: DeckConnection
  private device?: DeckDevice
  private session?: DeckSession
  private state: DeckState
  private pendingFrameFlush?: ReturnType<typeof setTimeout>
  private hostPoll?: ReturnType<typeof setInterval>
  private reconnectTimer?: ReturnType<typeof setTimeout>
  private reconnectAttempts = 0
  private foreground = true
  /** An explicit disconnect must never be undone by a pending resume. */
  private autoReconnect = false
  private resumeRevision = 0
  private pendingRequests = new Map<string, { sessionId: string; text: string }>()

  constructor() {
    this.state = {
      phase: 'boot',
      theme: loadTheme(),
      hosts: [],
      workspaces: [],
      sessions: [],
      chats: {},
      streaming: false,
      loadingSession: false,
      archivedSessionIds: [],
      pinnedSessionIds: readPinned(),
      notices: [],
      inspectorOpen: false,
      paletteOpen: false,
      settingsOpen: false,
      explorerOpen: false,
      mobileTab: 'session',
      filesOpen: false,
    }
    this.applyTheme()
  }

  // ---------------------------------------------------------------- store ---

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getState = (): DeckState => this.state

  private set(patch: Partial<DeckState>): void {
    this.state = { ...this.state, ...patch }
    for (const listener of this.listeners) listener()
  }

  private patchChat(sessionId: string, update: (items: ChatItem[]) => ChatItem[]): void {
    const items = this.state.chats[sessionId] ?? []
    const next = update(items)
    if (next === items) return
    this.state = { ...this.state, chats: { ...this.state.chats, [sessionId]: next } }
  }

  private scheduleFlush(): void {
    if (this.pendingFrameFlush !== undefined) return
    this.pendingFrameFlush = setTimeout(() => {
      this.pendingFrameFlush = undefined
      for (const listener of this.listeners) listener()
    }, 40)
  }

  notify(notice: Omit<Notice, 'id' | 'createdAt'>): void {
    const entry: Notice = { ...notice, id: `n-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, createdAt: Date.now() }
    this.set({ notices: [...this.state.notices.slice(-4), entry] })
    setTimeout(() => this.dismissNotice(entry.id), notice.tone === 'error' ? 9_000 : 5_000)
  }

  dismissNotice(id: string): void {
    this.set({ notices: this.state.notices.filter(notice => notice.id !== id) })
  }

  toggleTheme = (): void => {
    const theme = this.state.theme === 'dark' ? 'light' : 'dark'
    saveTheme(theme)
    this.state = { ...this.state, theme }
    this.applyTheme()
    for (const listener of this.listeners) listener()
  }

  private applyTheme(): void {
    document.documentElement.dataset.theme = this.state.theme
    document.documentElement.style.colorScheme = this.state.theme
    const meta = document.querySelector('meta[name="theme-color"]')
    if (meta !== null) meta.setAttribute('content', this.state.theme === 'dark' ? '#0c1013' : '#f4f1ea')
  }

  openPalette = (open: boolean): void => this.set({ paletteOpen: open })
  openInspector = (open: boolean): void => this.set({ inspectorOpen: open })
  openSettings = (open: boolean): void => this.set({ settingsOpen: open })
  openExplorer = (open: boolean): void => this.set({ explorerOpen: open })
  setMobileTab = (tab: DeckState['mobileTab']): void => this.set({ mobileTab: tab })
  openFiles = (open = true): void => this.set({ filesOpen: open })

  // ------------------------------------------------------------- bootstrap ---

  async boot(): Promise<void> {
    const session = loadSession()
    if (session !== undefined) {
      this.session = session
      this.device = loadDevice()
      if (this.device !== undefined) {
        this.set({ phase: 'ready', session, device: this.device })
        void this.refreshHosts()
        return
      }
    }
    this.set({ phase: 'login' })
  }

  async login(email: string, password: string): Promise<void> {
    this.set({ phase: 'boot', fatalError: undefined })
    try {
      const result = await apiLogin(email.trim(), password)
      const session: DeckSession = {
        account: result.account,
        serverOrigin: location.origin,
        webToken: result.token,
        webTokenExpiresAt: result.expiresAt,
      }
      saveSession(session)
      this.session = session
      let device = loadDevice()
      if (device === undefined) {
        device = await this.registerNewDevice(session)
      } else {
        device = await this.reuseDevice(session, device)
      }
      this.device = device
      this.set({ phase: 'ready', session, device })
      await this.refreshHosts()
    } catch (error) {
      const message = errorText(error)
      this.set({ phase: 'login', fatalError: message })
      throw error
    }
  }

  async logout(): Promise<void> {
    await this.disconnect()
    clearSession()
    clearLastHost()
    this.session = undefined
    this.set({
      phase: 'login',
      session: undefined,
      hosts: [],
      activeHost: undefined,
      workspaces: [],
      sessions: [],
      chats: {},
      activeSessionId: undefined,
      fatalError: undefined,
    })
  }

  /** Forget this browser's registered device identity as well as the login. */
  async forgetDevice(): Promise<void> {
    const device = this.device
    if (device !== undefined) {
      await revokeSelf(device.accessToken).catch(() => undefined)
      clearDevice()
      this.device = undefined
    }
    await this.logout()
    this.notify({ tone: 'info', title: '已清除本机设备身份', detail: '下次登录会重新注册一个浏览器设备。' })
  }

  // ---------------------------------------------------------------- hosts ---

  async refreshHosts(): Promise<void> {
    if (this.device === undefined) return
    try {
      const token = await this.ensureAccessToken()
      const hosts = await listHosts(token)
      const activeHostId = this.state.activeHost?.deviceId
      const activeHost = activeHostId === undefined
        ? undefined
        : hosts.find(host => host.deviceId === activeHostId)
      this.set({
        hosts,
        ...(activeHost !== undefined && this.state.activeHost !== undefined
          ? { activeHost: { ...this.state.activeHost, ...activeHost } }
          : {}),
      })
      this.startHostPoll()
    } catch (error) {
      if (error instanceof ApiError && error.code === 'ACCOUNT_AUTH_REQUIRED') {
        await this.requireReLogin(error.message)
        return
      }
      this.notify({ tone: 'warn', title: '刷新主机列表失败', detail: errorText(error) })
    }
  }

  private startHostPoll(): void {
    if (this.hostPoll !== undefined) return
    this.hostPoll = setInterval(() => {
      if (this.foreground && (this.state.phase === 'ready' || this.state.phase === 'connected')) {
        void this.refreshHosts().catch(() => undefined)
      }
    }, 12_000)
  }

  // --------------------------------------------------------------- resume ---

  /** Track page foreground state so suspended timers and stale hosts are handled
   * on return instead of leaking background polls or trusting a frozen socket. */
  setForeground(active: boolean): void {
    const wasForeground = this.foreground
    this.foreground = active
    // A new resume pass supersedes any probe still waiting on the old network.
    this.resumeRevision += 1
    // Nothing to verify when the user is on an empty host picker.
    if (active && !wasForeground && this.state.activeHost !== undefined) {
      void this.resumeAfterBackground(this.resumeRevision)
    }
  }

  private async resumeAfterBackground(revision: number): Promise<void> {
    const host = this.state.activeHost
    if (host === undefined) return
    // iOS freezes a PWA when the screen locks. The carrier, socket heartbeat or
    // authorization lease then lapses without any close event reaching the page.
    if (this.state.phase !== 'connected' || this.connection === undefined) {
      if (this.state.fatalError !== undefined) {
        try {
          await this.connectHost(host.deviceId)
        } catch {
          this.scheduleReconnect()
        }
        return
      }
      await this.refreshHosts().catch(() => undefined)
      return
    }
    const connection = this.connection
    const reachable = await this.probePresence()
    if (revision !== this.resumeRevision || this.connection !== connection) return
    if (reachable !== true) {
      this.connection = undefined
      await connection.close().catch(() => undefined)
      this.set({ phase: 'ready', connection: undefined, streaming: false })
      if (reachable === false) {
        this.notify({ tone: 'warn', title: '主机当前离线', detail: '主机恢复在线后会自动重连。' })
        this.scheduleReconnect()
      } else {
        this.notify({ tone: 'warn', title: '无法确认主机状态', detail: '可以点击主机卡片重新连接。' })
      }
      return
    }
    try {
      // A locally open socket proves nothing after a freeze; ask the Host.
      await connection.probe()
    } catch {
      if (this.connection !== connection) return
      this.connection = undefined
      await connection.close().catch(() => undefined)
      this.set({ phase: 'ready', connection: undefined, streaming: false })
      this.notify({ tone: 'warn', title: '已从后台返回，正在重连', detail: host.name })
      this.reconnectAttempts = 0
      this.scheduleReconnect()
      return
    }
    if (this.connection !== connection) return
    this.reconnectAttempts = 0
    await this.resyncAfterResume()
  }

  private scheduleReconnect(): void {
    if (!this.foreground || !this.autoReconnect || this.reconnectTimer !== undefined) return
    if (this.state.activeHost === undefined || this.state.session === undefined) return
    if (this.state.phase === 'connected') return
    // Full jitter over a bounded window, matching the native clients' recovery.
    const delay = Math.floor(Math.random() * Math.min(RECONNECT_CAP_MS, 2_000 * 2 ** this.reconnectAttempts))
    this.reconnectAttempts += 1
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined
      const host = this.state.activeHost
      if (host === undefined || !this.foreground) return
      void this.connectHost(host.deviceId).then(
        () => undefined,
        () => this.scheduleReconnect(),
      )
    }, delay)
  }

  /**
   * A prompt accepted by the old channel is never retried on the new one. Drop
   * its local echo and its streaming flag so the refreshed transcript shows the
   * Host's truth; returns the sessions that still need a history reload.
   */
  private releaseLocalEchoes(): Set<string> {
    const touched = new Set<string>()
    for (const request of this.pendingRequests.values()) touched.add(request.sessionId)
    if (touched.size === 0) return touched
    for (const sessionId of touched) {
      this.patchChat(sessionId, items => releasePendingEchoes(items, this.pendingRequests.values(), sessionId))
    }
    this.pendingRequests.clear()
    this.set({ streaming: false })
    return touched
  }

  private async resyncAfterResume(): Promise<void> {
    try {
      await this.loadCatalog()
      const active = this.state.activeSessionId
      // A live turn keeps streaming through its subscription; rewriting the
      // transcript mid-stream would drop deltas, so reconcile it later.
      if (active === undefined || this.state.streaming || this.state.loadingSession) return
      await this.openSession(active, 'history')
    } catch (error) {
      this.notify({ tone: 'warn', title: '恢复后台变更失败', detail: errorText(error) })
    }
  }

  async connectHost(hostId: string): Promise<void> {
    if (this.device === undefined) return
    if (this.reconnectTimer !== undefined) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = undefined
    const summary = this.state.hosts.find(host => host.deviceId === hostId)
    if (summary === undefined) throw new Error('主机不在当前列表中。')
    this.set({ phase: 'connecting', fatalError: undefined })
    this.autoReconnect = true
    this.reconnectAttempts = 0
    // A prompt in flight on the previous channel never reaches this one; its
    // local echo is refreshed from Host history below, but the streaming flag
    // must not survive or the refreshed transcript keeps showing "generating".
    const localOnly = this.releaseLocalEchoes()
    try {
      const token = await this.ensureAccessToken()
      const detail = await hostDetail(token, hostId)
      const device = this.device
      const connection = new DeckConnection(device, detail as HostDetail, {
        onFrame: frame => this.routeFrame(frame),
        onDiagnostics: diagnostics => this.applyDiagnostics(diagnostics),
        onClose: info => this.handleConnectionClose(info),
        onLog: (stage, data) => {
          if (stage === 'handshake-failed' || stage === 'disconnect') {
            this.notify({ tone: 'warn', title: `连接事件：${stage}`, detail: data?.reason === undefined ? undefined : String(data.reason) })
          }
        },
      })
      this.connection = connection
      connection.onClose(info => this.handleConnectionClose(info))
      await connection.connect()
      this.reconnectAttempts = 0
      saveLastHost(hostId)
      this.set({
        phase: 'connected',
        activeHost: detail as HostDetail,
      })
      this.applyDiagnostics(connection.diagnostics())
      await this.loadCatalog()
      const remembered = sessionStorage.getItem(ACTIVE_SESSION_KEY)
      const target = this.state.sessions.find(session => session.sessionId === remembered)
        ?? [...this.state.sessions].sort((a, b) => b.updatedAt - a.updatedAt)[0]
      if (target !== undefined) {
        // The Host history is authoritative unless a prompt still in flight is
        // only waiting for its own reply, in which case it keeps streaming.
        const running = this.state.sessions.find(session => session.sessionId === target.sessionId)?.running === true
        await this.openSession(target.sessionId, localOnly.size > 0 && running ? 'restore' : 'history')
      }
      this.notify({ tone: 'success', title: `已连接 ${detail.name}`, detail: '端到端加密通道已建立。' })
    } catch (error) {
      this.connection = undefined
      this.set({ phase: 'ready', fatalError: errorText(error) })
      this.notify({ tone: 'error', title: '连接主机失败', detail: errorText(error) })
      throw error
    }
  }

  private handleConnectionClose(info: { retryable: boolean; reason?: string }): void {
    if (this.state.phase !== 'connected') return
    this.connection = undefined
    this.set({ phase: 'ready', connection: undefined, streaming: false, loadingSession: false })
    this.notify({ tone: 'warn', title: '连接已断开', detail: info.reason ?? '可以点击主机卡片重新连接。' })
  }

  async disconnect(): Promise<void> {
    if (this.reconnectTimer !== undefined) clearTimeout(this.reconnectTimer)
    this.reconnectTimer = undefined
    this.autoReconnect = false
    this.resumeRevision += 1
    const connection = this.connection
    this.connection = undefined
    if (connection !== undefined) await connection.close().catch(() => undefined)
    if (this.hostPoll !== undefined) clearInterval(this.hostPoll)
    this.hostPoll = undefined
    this.set({ phase: this.state.session === undefined ? 'login' : 'ready', connection: undefined, streaming: false })
  }

  private applyDiagnostics(diagnostics: ConnectionDiagnostics): void {
    if (this.state.phase !== 'connected') return
    this.set({
      connection: {
        connectionId: diagnostics.connectionId,
        hostDeviceId: this.state.activeHost?.deviceId ?? '',
        connectedAt: diagnostics.connectedAt,
        mode: diagnostics.transportMode,
        relayBytesSent: diagnostics.bytesSent,
        relayBytesReceived: diagnostics.bytesReceived,
        rpcCount: diagnostics.rpcCount,
        negotiatedCapabilities: diagnostics.capabilities,
      },
    })
  }

  // --------------------------------------------------------------- catalog ---

  private requireConnection(): DeckConnection {
    if (this.connection === undefined) throw new Error('尚未连接任何主机。')
    return this.connection
  }

  async loadCatalog(): Promise<void> {
    const connection = this.requireConnection()
    const [workspaces, sessions] = await Promise.all([
      connection.hostClient.workspaceList(),
      connection.hostClient.sessionList(),
    ])
    const items = (workspaces.items ?? []) as WorkspaceView[]
    this.set({
      workspaces: items,
      sessions: (sessions ?? []) as RemoteSession[],
      archivedSessionIds: Array.isArray(workspaces.archivedSessionIds) ? workspaces.archivedSessionIds : [],
    })
  }

  /** Re-read the catalog and the open transcript (a cheap resync after a gap). */
  async resync(): Promise<void> {
    if (this.connection === undefined) return
    await this.loadCatalog()
    if (this.state.activeSessionId !== undefined) await this.openSession(this.state.activeSessionId, 'history')
  }

  // --------------------------------------------------------------- session ---

  /**
   * `force` skips the cached-transcript shortcut; `'history'` additionally
   * derives the streaming flag from Host history instead of trusting local
   * state left over from the previous channel.
   */
  async openSession(sessionId: string, force: boolean | 'history' | 'restore' = false): Promise<void> {
    if (this.connection === undefined) return
    if (!force && this.state.activeSessionId === sessionId && this.state.loadingSession === false
      && (this.state.chats[sessionId]?.length ?? 0) > 0) {
      this.set({ activeSessionId: sessionId, mobileTab: 'chat' })
      return
    }
    const previous = this.state.activeSessionId
    sessionStorage.setItem(ACTIVE_SESSION_KEY, sessionId)
    this.set({ activeSessionId: sessionId, loadingSession: true, mobileTab: 'chat' })
    try {
      const page: HarnessSessionHistoryPage = await this.connection.hostClient.sessionHistory(sessionId, undefined, 90)
      const events = page.events as unknown as RawHistoryEntry[]
      const folded = foldHistory(events, sessionId)
      const cached = previous === sessionId ? this.state.chats[sessionId] ?? [] : this.state.chats[sessionId] ?? []
      const merged = force === 'history'
        ? mergePending(cached.filter(item => item.kind === 'message' && item.failed !== undefined), folded)
        : mergePending(cached, folded)
      this.set({
        loadingSession: false,
        chats: { ...this.state.chats, [sessionId]: merged },
        streaming: force === 'history'
          ? this.state.sessions.find(session => session.sessionId === sessionId)?.running ?? false
          : force === 'restore' || this.state.streaming,
      })
      void this.loadModels(sessionId)
    } catch (error) {
      this.set({ loadingSession: false })
      this.notify({ tone: 'error', title: '读取会话失败', detail: errorText(error) })
    }
  }

  private async loadModels(sessionId: string): Promise<void> {
    try {
      const catalog = await this.requireConnection().hostClient.sessionModels(sessionId)
      this.set({ modelCatalog: catalog as unknown as ModelCatalog })
    } catch {
      this.set({ modelCatalog: undefined })
    }
  }

  async newSession(workspaceId: string): Promise<void> {
    try {
      const result = await this.requireConnection().hostClient.sessionCreate(workspaceId)
      await this.loadCatalog()
      await this.openSession(result.sessionId)
      this.set({ mobileTab: 'chat', explorerOpen: false })
      this.notify({ tone: 'success', title: '已创建新会话' })
    } catch (error) {
      this.notify({ tone: 'error', title: '创建会话失败', detail: errorText(error) })
    }
  }

  async renameSession(sessionId: string, title: string): Promise<void> {
    try {
      await this.requireConnection().hostClient.sessionRename(sessionId, title)
      this.set({ sessions: this.state.sessions.map(session => session.sessionId === sessionId ? { ...session, title } : session) })
    } catch (error) {
      this.notify({ tone: 'error', title: '重命名失败', detail: errorText(error) })
    }
  }

  async togglePin(sessionId: string): Promise<void> {
    const pinned = this.state.pinnedSessionIds.includes(sessionId)
      ? this.state.pinnedSessionIds.filter(id => id !== sessionId)
      : [...this.state.pinnedSessionIds, sessionId]
    localStorage.setItem(PIN_KEY, JSON.stringify(pinned))
    this.set({ pinnedSessionIds: pinned })
  }

  // ------------------------------------------------------------------ chat ---

  /**
   * Reads the bytes of an attachment referenced by session history so an image
   * that was never embedded in the event stream can still be previewed. Only the
   * session it belongs to may read it; the Host enforces that as well.
   */
  async loadImageAttachment(sessionId: string, image: ChatImage): Promise<string> {
    const inline = chatImagePreviewUrl(image)
    if (inline !== undefined) return inline
    const connection = this.connection
    if (connection === undefined) throw new Error('尚未连接主机')
    const reference = attachmentReference(image)
    if (Object.keys(reference).length === 0) throw new Error('该图片没有可读取的附件引用')
    const { data } = await connection.hostClient.sessionAttachment(sessionId, reference)
    const mediaType = image.mediaType ?? 'image/png'
    const base64 = data.includes(',') ? attachmentBase64(data) : data
    return `data:${mediaType};base64,${base64}`
  }

  async sendPrompt(text: string, drafts: DraftAttachment[] = []): Promise<void> {
    const sessionId = this.state.activeSessionId
    const connection = this.connection
    if (sessionId === undefined || connection === undefined) return
    const trimmed = text.trim()
    if (trimmed.length === 0 && drafts.length === 0) return

    // Images travel inline as base64; any other file has to be uploaded first
    // and referenced by receipt, which the current protocol does not stage yet.
    const images: { mediaType: string; data: string; name?: string }[] = []
    for (const draft of drafts) {
      if (draft.kind !== 'image') continue
      if (draft.dataUrl === undefined) continue
      images.push({ mediaType: draft.mediaType, data: attachmentBase64(draft.dataUrl), ...(draft.name ? { name: draft.name } : {}) })
    }

    const localId = `local:${crypto.randomUUID()}`
    this.patchChat(sessionId, items => appendLocalUser(items, sessionId, localId, trimmed))
    this.set({ streaming: true })
    try {
      await connection.hostClient.sessionPrompt(sessionId, trimmed, undefined, images)
      this.pendingRequests.set(localId, { sessionId, text: trimmed })
    } catch (error) {
      this.set({ streaming: false })
      this.patchChat(sessionId, items => items.map(item => item.id === localId && item.kind === 'message'
        ? { ...item, failed: errorText(error) }
        : item))
      this.notify({ tone: 'error', title: '发送失败', detail: errorText(error) })
    }
  }

  async cancelRun(): Promise<void> {
    const sessionId = this.state.activeSessionId
    if (sessionId === undefined || this.connection === undefined) return
    try {
      await this.connection.hostClient.sessionCancel(sessionId)
      this.notify({ tone: 'info', title: '已请求中止当前回合' })
    } catch (error) {
      this.notify({ tone: 'error', title: '中止失败', detail: errorText(error) })
    }
  }

  async respondApproval(item: ChatApproval, outcome: 'allowed-once' | 'rejected'): Promise<void> {
    if (this.connection === undefined) return
    this.patchChat(item.sessionId, items => items.map(entry => entry.id === item.id && entry.kind === 'approval' ? { ...entry, outcome } : entry))
    try {
      await this.connection.hostClient.respondApproval(item.frameRpcId, item.sessionId, item.approvalId, outcome)
    } catch (error) {
      this.patchChat(item.sessionId, items => items.map(entry => entry.id === item.id && entry.kind === 'approval' ? { ...entry, outcome: undefined } : entry))
      this.notify({ tone: 'error', title: '提交审批失败', detail: errorText(error) })
    }
  }

  async respondQuestion(item: ChatQuestion, answers: Array<{ id: string; selected: string[]; custom?: string }>): Promise<void> {
    if (this.connection === undefined) return
    this.patchChat(item.sessionId, items => items.map(entry => entry.id === item.id && entry.kind === 'question' ? { ...entry, outcome: 'answered' } : entry))
    try {
      await this.connection.hostClient.respondQuestion(item.frameRpcId, item.sessionId, { answers })
    } catch (error) {
      this.patchChat(item.sessionId, items => items.map(entry => entry.id === item.id && entry.kind === 'question' ? { ...entry, outcome: undefined } : entry))
      this.notify({ tone: 'error', title: '提交回答失败', detail: errorText(error) })
    }
  }

  async selectModel(provider: string, model: string, reasoningEffort?: string): Promise<void> {
    const sessionId = this.state.activeSessionId
    if (sessionId === undefined || this.connection === undefined) return
    try {
      await this.connection.hostClient.sessionSelectModel(sessionId, {
        provider,
        model,
        ...(reasoningEffort === undefined ? {} : { reasoningEffort }),
      })
      const catalog = this.state.modelCatalog
      this.set({ modelCatalog: catalog === undefined ? undefined : { ...catalog, current: { provider, model, ...(reasoningEffort === undefined ? {} : { reasoningEffort }) } } })
      this.notify({ tone: 'success', title: '模型已切换', detail: `${provider} · ${model}` })
    } catch (error) {
      this.notify({ tone: 'error', title: '切换模型失败', detail: errorText(error) })
    }
  }

  // ----------------------------------------------------------------- files ---

  async loadFiles(path: string): Promise<void> {
    const sessionId = this.state.activeSessionId
    if (sessionId === undefined || this.connection === undefined) return
    const gateway = this.connection.gateway
    const result = await gateway.call<{ path?: string; entries?: unknown[]; truncated?: boolean }>('workspaceFiles/list', {
      args: { workspaceFileScopeId: sessionId, path: path === '' ? '.' : path },
    })
    const entries = (Array.isArray(result.entries) ? result.entries : []).flatMap(entry => {
      if (typeof entry !== 'object' || entry === null) return []
      const record = entry as Record<string, unknown>
      const name = typeof record.name === 'string' ? record.name : undefined
      if (name === undefined) return []
      const kind = record.type === 'directory' || record.kind === 'directory' || record.isDirectory === true
        ? 'directory' as const
        : 'file' as const
      return [{
        name,
        path: typeof record.path === 'string' ? record.path : `${path === '' || path === '.' ? '' : `${path}/`}${name}`,
        type: kind,
        ...(typeof record.size === 'number' ? { size: record.size } : {}),
        ...(typeof record.modifiedAt === 'number' ? { modifiedAt: record.modifiedAt } : {}),
      }]
    })
    this.set({
      files: {
        path: typeof result.path === 'string' ? result.path : path,
        entries,
        ...(result.truncated === true ? { truncated: true } : {}),
      },
    })
  }

  async readFile(path: string): Promise<string> {
    const sessionId = this.state.activeSessionId
    if (sessionId === undefined || this.connection === undefined) throw new Error('未打开会话。')
    const result = await this.connection.gateway.call<{ text?: string; eof?: boolean; lines?: number }>('workspaceFiles/read', {
      args: { workspaceFileScopeId: sessionId, path, range: { offset: 1, limit: 400 } },
    })
    return typeof result.text === 'string' ? result.text : ''
  }

  // ------------------------------------------------------------- frame bus ---

  private routeFrame(frame: HarnessClientFrame): void {
    const payload = frame.payload as Record<string, unknown>
    const type = typeof payload.type === 'string' ? payload.type : undefined
    if (type === undefined) return
    if (type === 'session/event') {
      const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined
      const event = payload.event as RawEvent | undefined
      if (sessionId === undefined || event === undefined) return
      const echo = event.type === 'user/message' ? userEcho(event) : undefined
      if (echo !== undefined) {
        const pending = [...this.pendingRequests.entries()].find(([, request]) => request.sessionId === sessionId && request.text === echo.text)
        if (pending !== undefined) {
          const [localId] = pending
          this.pendingRequests.delete(localId)
          this.patchChat(sessionId, items => items.filter(item => item.id !== localId))
        }
      }
      this.patchChat(sessionId, items => applyEvent(items, event, sessionId))
      if (event.type === 'turn/start') this.set({ streaming: true })
      if (event.type === 'turn/end') this.set({ streaming: false })
      if (event.type === 'user/message') {
        const data = (event.data ?? {}) as Record<string, unknown>
        const message = typeof data.message === 'object' && data.message !== null ? data.message as Record<string, unknown> : data
        const source = typeof message.source === 'object' && message.source !== null ? message.source as Record<string, unknown> : undefined
        if (source?.kind === 'user' && typeof source.rpcId === 'string') this.pendingRequests.delete(source.rpcId)
      }
      this.scheduleFlush()
      return
    }
    if (type === 'approval/requested') {
      const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined
      if (sessionId !== undefined) this.patchChat(sessionId, items => applyApprovalRequest(items, payload, frame.rpcId))
      this.notify({ tone: 'warn', title: '主机请求审批', detail: '请在对话中允许或拒绝本次工具调用。' })
      this.scheduleFlush()
      return
    }
    if (type === 'approval/resolved') {
      const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined
      if (sessionId !== undefined) this.patchChat(sessionId, items => applyApprovalResolved(items, payload))
      this.scheduleFlush()
      return
    }
    if (type === 'question/requested') {
      const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined
      if (sessionId !== undefined) this.patchChat(sessionId, items => applyQuestionRequest(items, payload, frame.rpcId))
      this.scheduleFlush()
      return
    }
    if (type === 'question/resolved') {
      const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined
      if (sessionId !== undefined) this.patchChat(sessionId, items => applyQuestionResolved(items, payload))
      this.scheduleFlush()
      return
    }
    if (type === 'session/status') {
      const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined
      const running = payload.running === true
      if (sessionId !== undefined) {
        this.set({
          sessions: this.state.sessions.map(session => session.sessionId === sessionId ? { ...session, running } : session),
          ...(sessionId === this.state.activeSessionId ? { streaming: running } : {}),
        })
      }
      return
    }
    if (type === 'session/activity') {
      const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined
      const updatedAt = typeof payload.updatedAt === 'number' ? payload.updatedAt : undefined
      if (sessionId !== undefined && updatedAt !== undefined) {
        this.set({ sessions: this.state.sessions.map(session => session.sessionId === sessionId ? { ...session, updatedAt } : session) })
      }
      return
    }
    if (type === 'session/projection') {
      const sessionId = typeof payload.sessionId === 'string' ? payload.sessionId : undefined
      if (sessionId !== undefined && payload.key === 'title' && typeof payload.value === 'string') {
        this.set({ sessions: this.state.sessions.map(session => session.sessionId === sessionId ? { ...session, title: payload.value as string } : session) })
      }
      return
    }
    if (type === 'session/catalog-changed') {
      void this.loadCatalog().catch(() => undefined)
      return
    }
    if (type === 'stream/closed') {
      if (payload.reason === 'failed') this.notify({ tone: 'warn', title: '实时事件流中断', detail: '点击「重新同步」恢复。' })
    }
  }

  // ------------------------------------------------------------------ auth ---

  private async requireReLogin(message: string): Promise<void> {
    await this.disconnect()
    clearSession()
    this.session = undefined
    this.set({ phase: 'login', fatalError: message })
  }

  /** Register a brand-new browser identity for this account. */
  private async registerNewDevice(session: DeckSession): Promise<DeckDevice> {
    const identity = createDeviceIdentity(suggestDeviceName())
    const tokens = await registerClientDevice(session.webToken, identity)
    const device: DeckDevice = { ...identity, ...tokens }
    saveDevice(device)
    return device
  }

  /**
   * Reuse the stored identity. The X25519 key never expires; only the short
   * lived tokens do. An expired refresh token is repaired by re-registering the
   * same deviceId + identityKey with the fresh account token, so long-idle
   * browsers keep their host-side identity instead of silently rotating it.
   */
  private async reuseDevice(session: DeckSession, device: DeckDevice): Promise<DeckDevice> {
    try {
      return await this.refreshTokens(device, true)
    } catch (error) {
      const recovery = classifyDeviceRecovery(error)
      if (recovery === 'reregister') {
        const tokens = await registerClientDevice(session.webToken, device)
        const next: DeckDevice = { ...device, ...tokens }
        saveDevice(next)
        return next
      }
      if (recovery === 'new-identity') {
        clearDevice()
        return this.registerNewDevice(session)
      }
      throw error
    }
  }

  private async ensureAccessToken(): Promise<string> {
    let device = this.device ?? loadDevice()
    if (device === undefined) throw new Error('设备身份不存在，请重新登录。')
    if (Date.now() > device.accessTokenExpiresAt - 60_000) {
      try {
        device = await this.refreshTokens(device)
      } catch (error) {
        if (classifyDeviceRecovery(error) !== 'fail') {
          await this.requireReLogin('登录已过期，请重新登录。')
        }
        throw error
      }
    }
    return device.accessToken
  }

  private async refreshTokens(device: DeckDevice, force = false): Promise<DeckDevice> {
    if (!force && Date.now() < device.accessTokenExpiresAt - 60_000) return device
    const tokens = await refreshDevice(device.deviceId, device.refreshToken)
    const next: DeckDevice = { ...device, ...tokens }
    saveDevice(next)
    this.device = next
    return next
  }

  /** Manually retry after a failed frame subscription. */
  async repair(): Promise<void> {
    try {
      await this.disconnect()
      const active = this.state.activeHost
      if (active !== undefined) await this.connectHost(active.deviceId)
      else await this.refreshHosts()
    } catch (error) {
      this.notify({ tone: 'error', title: '重新同步失败', detail: errorText(error) })
    }
  }

  /** Probe presence for the active host (used by the inspector). */
  async probePresence(): Promise<boolean | undefined> {
    if (this.device === undefined || this.state.activeHost === undefined) return undefined
    try {
      const token = await this.ensureAccessToken()
      const presence = await hostPresence(token, this.state.activeHost.deviceId)
      return presence.online
    } catch {
      return undefined
    }
  }

  clientVersion = CLIENT_VERSION
}

function userEcho(event: RawEvent): { text: string } | undefined {
  const data = (event.data ?? {}) as Record<string, unknown>
  const message = typeof data.message === 'object' && data.message !== null ? data.message as Record<string, unknown> : data
  const source = typeof message.source === 'object' && message.source !== null ? message.source as Record<string, unknown> : undefined
  if (source?.kind !== 'user') return undefined
  const content = Array.isArray(message.content) ? message.content : []
  const text = content.flatMap(block => typeof block === 'object' && block !== null && (block as Record<string, unknown>).type === 'text'
    && typeof (block as Record<string, unknown>).text === 'string' ? [(block as Record<string, unknown>).text as string] : []).join('\n')
  return { text }
}

/** Drop local user echoes whose prompt was accepted by a channel that is gone. */
export function releasePendingEchoes(
  items: ChatItem[],
  pending: Iterable<{ sessionId: string; text: string }>,
  sessionId: string,
): ChatItem[] {
  const texts = new Set<string>()
  for (const request of pending) if (request.sessionId === sessionId) texts.add(request.text)
  if (texts.size === 0) return items
  return items.filter(item => !(item.kind === 'message' && item.role === 'user'
    && item.failed === undefined && texts.has(item.text)))
}

function mergePending(cached: ChatItem[], folded: ChatItem[]): ChatItem[] {
  const ids = new Set(folded.map(item => item.id))
  const pending = cached.filter(item => (item.kind === 'approval' || item.kind === 'question')
    && item.outcome === undefined && !ids.has(item.id))
  return pending.length === 0 ? folded : [...folded, ...pending]
}

function readPinned(): string[] {
  try {
    const raw = localStorage.getItem(PIN_KEY)
    if (raw === null) return []
    const parsed = JSON.parse(raw) as unknown
    return Array.isArray(parsed) ? parsed.filter((value): value is string => typeof value === 'string') : []
  } catch {
    return []
  }
}

export function errorText(error: unknown): string {
  if (error instanceof RemoteGatewayError) {
    const details = typeof error.details === 'object' && error.details !== null ? error.details as Record<string, unknown> : undefined
    if (typeof details?.reason === 'string') return `${error.message}（${details.reason}）`
    return error.message
  }
  if (error instanceof ApiError) return error.message
  if (error instanceof Error) return error.message
  return String(error)
}

export function hostName(host: HostSummary | HostDetail | undefined): string {
  if (host === undefined) return '未选择主机'
  return host.name.length > 0 ? host.name : host.deviceId.slice(0, 8)
}

export function relativeTime(time: number | undefined): string {
  if (time === undefined || !Number.isFinite(time) || time <= 0) return '—'
  const delta = Date.now() - time
  if (delta < 60_000) return '刚刚'
  if (delta < 3_600_000) return `${Math.floor(delta / 60_000)} 分钟前`
  if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)} 小时前`
  return `${Math.floor(delta / 86_400_000)} 天前`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`
}
