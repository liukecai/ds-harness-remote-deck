/** Shared types for the Deck web console. */

export type ThemeMode = 'dark' | 'light'

export type Phase = 'boot' | 'login' | 'ready' | 'connecting' | 'connected' | 'error'

export interface DeckSession {
  account: string
  serverOrigin: string
  webToken: string
  webTokenExpiresAt: number
}

export interface DeckDevice {
  deviceId: string
  name: string
  platform: string
  identityKey: string
  privateKey: string
  accessToken: string
  accessTokenExpiresAt: number
  refreshToken: string
  refreshTokenExpiresAt: number
}

export interface HostSummary {
  deviceId: string
  name: string
  role: 'host' | 'client'
  platform: string
  clientVersion?: string
  harnessVersion?: string
  online: boolean
  lastSeenAt?: number
  attentionDigest?: string
}

export interface HostDetail extends HostSummary {
  identityKey: string
}

export interface WorkspaceView {
  workspaceId: string
  path: string
  title: string
  sessionIds: string[]
  createdAt: string
  updatedAt: string
}

export interface RemoteSession {
  sessionId: string
  updatedAt: number
  running: boolean
  blank: boolean
  title?: string
  parentSessionId?: string
  cwd?: string
  agentPreset?: string
  origin?: 'subagent' | 'side'
  /** Host session projections (title, imageLimits, inbox, …) as delivered by `session/list`. */
  projections?: {
    asOfSeq?: number
    values?: Record<string, unknown>
  }
}

export interface ConnectionInfo {
  connectionId: string
  hostDeviceId: string
  connectedAt: number
  mode: string
  relayBytesSent: number
  relayBytesReceived: number
  rpcCount: number
  negotiatedCapabilities: readonly string[]
}

export type ChatItem =
  | ChatMessage
  | ChatTool
  | ChatApproval
  | ChatQuestion

/** One user-attached image; `url`/`data` are present when the Host echoed the bytes. */
export interface ChatImage {
  name?: string
  mediaType?: string
  /** Base64 payload without the data-URL prefix. */
  data?: string
  /** `data:image/...;base64,...` preview, when already known locally. */
  url?: string
  attachmentId?: string
  bytes?: number
  width?: number
  height?: number
}

/** One user-submitted file attachment (staged through the official file service). */
export interface ChatFileAttachment {
  name: string
  bytes?: number
  mediaType?: string
  attachmentId?: string
  /** Present while a client-side upload is still in flight. */
  uploading?: boolean
}

export interface ChatMessage {
  kind: 'message'
  id: string
  sessionId: string
  role: 'user' | 'assistant' | 'system'
  text: string
  reasoning?: string
  createdAt: number
  streaming?: boolean
  replyGroup?: string
  usageOnly?: boolean
  context?: boolean
  failed?: string
  images?: ChatImage[]
  files?: ChatFileAttachment[]
}

export interface ChatTool {
  kind: 'tool'
  id: string
  sessionId: string
  toolName: string
  toolKey?: string
  summary?: string
  arguments?: string
  detail?: string
  state: 'running' | 'finished' | 'failed'
  createdAt: number
  replyGroup?: string
}

export interface ApprovalQuestionOption {
  id: string
  label: string
  description?: string
}

export interface ChatApproval {
  kind: 'approval'
  id: string
  sessionId: string
  approvalId: string
  frameRpcId: string
  toolName: string
  reason?: string
  outcome?: 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'
  createdAt: number
}

export interface QuestionItem {
  id: string
  header?: string
  question: string
  options?: ApprovalQuestionOption[]
  multiSelect?: boolean
}

export interface ChatQuestion {
  kind: 'question'
  id: string
  sessionId: string
  frameRpcId: string
  questions: QuestionItem[]
  outcome?: 'answered' | 'cancelled' | 'queued'
  createdAt: number
}

export interface Notice {
  id: string
  tone: 'info' | 'success' | 'warn' | 'error'
  title: string
  detail?: string
  createdAt: number
}

export interface ModelSelection {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface ModelGroup {
  id: string
  name: string
  models: Array<{
    id: string
    name: string
    description?: string
    reasoning?: { efforts: Array<{ id: string; name: string }>; defaultEffort?: string }
  }>
}

export interface ModelCatalog {
  current: ModelSelection
  routable: boolean
  groups: ModelGroup[]
  failures: Array<{ id: string; name: string; message: string }>
}

export interface FileEntry {
  name: string
  path: string
  type: 'file' | 'directory'
  size?: number
  modifiedAt?: number
}

export interface FileListing {
  path: string
  entries: FileEntry[]
  truncated?: boolean
}

export interface FileContent {
  path: string
  text: string
  truncated?: boolean
  binary?: boolean
}

export interface DeckState {
  phase: Phase
  fatalError?: string
  theme: ThemeMode
  session?: DeckSession
  device?: DeckDevice
  hosts: HostSummary[]
  activeHost?: HostDetail
  connection?: ConnectionInfo
  workspaces: WorkspaceView[]
  sessions: RemoteSession[]
  activeSessionId?: string
  chats: Record<string, ChatItem[]>
  streaming: boolean
  loadingSession: boolean
  modelCatalog?: ModelCatalog
  archivedSessionIds: string[]
  pinnedSessionIds: string[]
  notices: Notice[]
  inspectorOpen: boolean
  paletteOpen: boolean
  settingsOpen: boolean
  explorerOpen: boolean
  mobileTab: 'hosts' | 'session' | 'chat' | 'settings'
  files?: FileListing
  filesOpen: boolean
}
