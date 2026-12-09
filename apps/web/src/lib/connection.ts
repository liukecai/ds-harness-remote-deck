import {
  HarnessAlphaClient,
  RemoteClientCore,
  RemoteTypertGateway,
  probeRemoteHostFeatures,
  type HarnessClientFrame,
  type RemoteHostFeatures,
} from '@dsh-remote/client-core'
import { AdaptiveTransport, type AdaptiveConnectionDetails, type RtcIceServer } from '@dsh-remote/webrtc'
import { SecureTransport } from './secure-transport'
import type { DeckDevice, HostDetail } from './types'

/**
 * One authenticated client↔host session: control WebSocket, negotiated carrier
 * (LAN → P2P → TURN → Relay), Noise IK secure channel and the Harness business
 * client on top. Deliberately transport-agnostic so the console can reconnect
 * without rebuilding UI state.
 */

export interface ConnectionDiagnostics {
  transportMode: string
  path: 'lan' | 'p2p' | 'turn' | 'relay' | 'unknown'
  connectedAt: number
  connectionId: string
  capabilities: readonly string[]
  bytesSent: number
  bytesReceived: number
  rpcCount: number
}

export interface ConnectionHooks {
  onFrame: (frame: HarnessClientFrame) => void
  onDiagnostics?: (diagnostics: ConnectionDiagnostics) => void
  onClose?: (info: { retryable: boolean; reason?: string }) => void
  onLog?: (stage: string, detail?: Record<string, unknown>) => void
}

export class DeckConnection {
  private transport?: AdaptiveTransport
  private secure?: SecureTransport
  private core?: RemoteClientCore
  private alpha?: HarnessAlphaClient
  private features?: RemoteHostFeatures
  private rpcCount = 0
  private connectedAt = 0
  private closeHandlers = new Set<(info: { retryable: boolean; reason?: string }) => void>()
  private closed = false
  private healthTimer?: ReturnType<typeof setInterval>

  constructor(
    private readonly device: DeckDevice,
    private readonly host: HostDetail,
    private readonly hooks: ConnectionHooks,
    private readonly options: { forceRelay?: boolean } = {},
  ) {}

  get ready(): boolean { return this.alpha !== undefined && this.transport !== undefined }

  get hostClient(): HarnessAlphaClient {
    if (this.alpha === undefined) throw new Error('尚未连接主机。')
    return this.alpha
  }

  get gateway(): RemoteTypertGateway {
    if (this.core === undefined) throw new Error('尚未连接主机。')
    return new RemoteTypertGateway(this.core)
  }

  get hostFeatures(): RemoteHostFeatures | undefined { return this.features }

  async connect(): Promise<void> {
    this.closed = false
    this.connectedAt = Date.now()
    this.rpcCount = 0
    const transport = new AdaptiveTransport(websocketUrl(), {
      role: 'client',
      deviceId: this.device.deviceId,
      accessToken: this.device.accessToken,
      refreshAccessToken: undefined,
      targetDeviceId: this.host.deviceId,
      capabilities: [
        'transport.lan',
        'transport.p2p',
        'transport.turn',
        'transport.relay',
        'transport.relay.attach',
        'gateway.discovery.v1',
        'harness.api.v1',
      ],
      forceRelay: this.options.forceRelay === true,
      preferredTransports: this.options.forceRelay === true ? ['relay'] : ['lan', 'p2p', 'turn', 'relay'],
      negotiateTimeoutMs: 4_500,
      iceServersTimeoutMs: 5_000,
      fetchIceServers: connectionId => this.fetchIceServers(connectionId),
      onDisconnect: event => {
        this.hooks.onLog?.('disconnect', { reason: event.reason, closeCode: event.closeCode, transport: event.transport })
      },
      onWebRtcFallback: error => {
        this.hooks.onLog?.('webrtc-fallback', { reason: error.message })
      },
    })
    this.transport = transport
    const secure = new SecureTransport(
      transport,
      { deviceId: this.device.deviceId, privateKey: this.device.privateKey, publicKey: this.device.identityKey },
      { deviceId: this.host.deviceId, identityKey: this.host.identityKey },
      undefined,
      (stage, detail) => this.hooks.onLog?.(stage, detail),
    )
    this.secure = secure
    const core = new RemoteClientCore(secure, 35_000)
    this.core = core
    core.onClose?.(() => {
      if (this.closed) return
      this.closed = true
      this.alpha?.close(false).catch(() => undefined)
      this.alpha = undefined
      for (const handler of this.closeHandlers) handler({ retryable: true, reason: '控制通道已断开' })
    })
    await core.connect()
    const features = await probeRemoteHostFeatures(core, this.host.clientVersion)
    this.features = features
    if (!features.remoteGateway) throw new Error('目标主机未启用 Harness 远程业务通道。')
    const alpha = new HarnessAlphaClient(
      core,
      {
        clientVersion: this.host.clientVersion,
        harnessVersion: this.host.harnessVersion,
        capabilities: features.capabilities,
        ...(features.sessionFormat === undefined ? {} : { sessionFormat: features.sessionFormat }),
      },
      frame => {
        this.rpcCount += 1
        this.hooks.onFrame(frame)
      },
    )
    alpha.start()
    this.alpha = alpha
    this.connectedAt = Date.now()
    this.publishDiagnostics()
    this.healthTimer = setInterval(() => this.publishDiagnostics(), 4_000)
  }

  /** Bounded encrypted round trip. A locally open socket proves nothing once
   * the page was frozen (iOS lock screen), so resume must ask the Host. */
  probe(): Promise<void> {
    const core = this.core
    if (core === undefined || this.closed) return Promise.reject(new Error('连接已关闭。'))
    return core.rpc('harness.transport.describe', {}, undefined, { timeoutMs: 8_000 }).then(() => undefined)
  }

  onClose(handler: (info: { retryable: boolean; reason?: string }) => void): () => void {
    this.closeHandlers.add(handler)
    return () => this.closeHandlers.delete(handler)
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    if (this.healthTimer !== undefined) clearInterval(this.healthTimer)
    this.healthTimer = undefined
    const alpha = this.alpha
    this.alpha = undefined
    await alpha?.close(false).catch(() => undefined)
    await this.secure?.close().catch(() => undefined)
    await this.transport?.close().catch(() => undefined)
    this.core = undefined
  }

  async connectionDetails(): Promise<AdaptiveConnectionDetails | undefined> {
    return this.transport?.connectionDetails?.().catch(() => undefined)
  }

  diagnostics(): ConnectionDiagnostics {
    const stats = this.transport?.getStats()
    const details = this.transport?.connectionDetails
    const path = findPath(this.transport)
    return {
      transportMode: stats?.mode ?? 'Disconnected',
      path,
      connectedAt: this.connectedAt,
      connectionId: safeConnectionId(this.transport),
      capabilities: this.features?.capabilities ?? [],
      bytesSent: stats?.bytesSent ?? 0,
      bytesReceived: stats?.bytesReceived ?? 0,
      rpcCount: this.rpcCount,
    }
  }

  private publishDiagnostics(): void {
    if (this.closed) return
    this.hooks.onDiagnostics?.(this.diagnostics())
  }

  private async fetchIceServers(connectionId: string): Promise<RtcIceServer[]> {
    const response = await fetch(`/api/v1/turn/credentials?connection_id=${encodeURIComponent(connectionId)}`, {
      headers: { Authorization: `Bearer ${this.device.accessToken}` },
    })
    if (!response.ok) return []
    const payload = await response.json() as { iceServers?: Array<{ urls: string | string[]; username?: string; credential?: string }> }
    return (payload.iceServers ?? []).map(server => ({
      urls: server.urls,
      ...(server.username === undefined ? {} : { username: server.username }),
      ...(server.credential === undefined ? {} : { credential: server.credential }),
    }))
  }
}

function websocketUrl(): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${location.host}/ws/v1/connect`
}

function findPath(transport: AdaptiveTransport | undefined): ConnectionDiagnostics['path'] {
  try {
    const details = (transport as unknown as { connectionDetails?: () => { webRtc?: { transport?: string } } }).connectionDetails
    if (typeof details !== 'function') return 'unknown'
    const value = transport?.getStats()
    if (value?.mode === 'LAN') return 'lan'
    if (value?.mode === 'P2P') return 'p2p'
    if (value?.mode === 'TURN') return 'turn'
    if (value?.mode === 'Relay') return 'relay'
  } catch {
    // Diagnostics must never break the console.
  }
  return 'unknown'
}

function safeConnectionId(transport: AdaptiveTransport | undefined): string {
  try {
    return transport?.connectionInfo().connectionId ?? ''
  } catch {
    return ''
  }
}
