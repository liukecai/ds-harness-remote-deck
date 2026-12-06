import { afterEach, describe, expect, it } from 'vitest'
import {
  NoiseIkSession,
  createNoisePrologue,
  generateKeyPair,
} from '@dsh-remote/crypto'
import {
  SecureMessageCodec,
  createRpcResponse,
  createEvent,
  decodeMessage,
  encodeMessage,
  type RemoteMessage,
} from '@dsh-remote/protocol'
import type { SecureHandshakeTransport } from '@dsh-remote/webrtc'
import { HarnessAlphaClient, RemoteClientCore, probeRemoteHostFeatures, type HarnessClientFrame } from '@dsh-remote/client-core'
import { SecureTransport } from '../src/lib/secure-transport'
import { applyApprovalRequest, applyEvent, foldHistory } from '../src/lib/chat-reducer'

/**
 * In-process Host peer. It speaks the real wire contract (Noise IK responder,
 * SecureMessageCodec framing, RemoteMessage RPC and stream events) so the test
 * exercises the same secure-channel plumbing the browser uses in production.
 */
class FakeHostWire implements SecureHandshakeTransport {
  readonly hostNoise: NoiseIkSession
  readonly incoming = new SecureMessageCodec()
  readonly outgoing = new SecureMessageCodec()
  private messageHandler?: (data: Uint8Array) => void
  private handshakeHandler?: (step: number, data: Uint8Array) => void
  private readonly closeHandlers = new Set<() => void>()
  readonly streams = new Map<string, string>()
  readonly received: string[] = []
  clientId = ''
  closed = false

  constructor(
    private readonly hostIdentity: { deviceId: string; privateKey: string; publicKey: string },
    private readonly clientIdentity: { deviceId: string; identityKey: string },
    private readonly server: (wire: FakeHostWire, method: string, params: unknown) => unknown,
  ) {
    this.hostNoise = new NoiseIkSession({
      role: 'responder',
      localPrivateKey: hostIdentity.privateKey,
      localPublicKey: hostIdentity.publicKey,
      remotePublicKey: clientIdentity.identityKey,
      prologue: createNoisePrologue('conn-test-1', hostIdentity.deviceId, clientIdentity.deviceId),
    })
  }

  async connect(): Promise<void> {}

  async send(data: Uint8Array): Promise<void> {
    try {
      const plaintext = this.incoming.decode(this.hostNoise.decrypt(data))
      if (plaintext === undefined) return
      this.handleHostMessage(decodeMessage(plaintext))
    } catch (error) {
      throw error
    }
  }

  async sendHandshake(step: number, data: Uint8Array): Promise<void> {
    expect(step).toBe(1)
    this.hostNoise.readHandshake(data)
    const reply = this.hostNoise.writeHandshake()
    queueMicrotask(() => this.handshakeHandler?.(2, reply))
  }

  connectionInfo() {
    return { connectionId: 'conn-test-1', localDeviceId: this.clientIdentity.deviceId, remoteDeviceId: this.hostIdentity.deviceId }
  }

  onHandshake(handler: (step: number, data: Uint8Array) => void): () => void {
    this.handshakeHandler = handler
    return () => { this.handshakeHandler = undefined }
  }

  onMessage(handler: (data: Uint8Array) => void): () => void {
    this.messageHandler = handler
    return () => { this.messageHandler = undefined }
  }

  onClose(handler: (error?: Error) => void): () => void {
    this.closeHandlers.add(() => handler())
    return () => { this.closeHandlers.clear() }
  }

  async close(): Promise<void> {
    this.closed = true
    for (const handler of this.closeHandlers) handler()
  }

  getStats() { return { mode: 'Relay' as const, connected: !this.closed } }

  /** Send one RemoteMessage from the Host side, encrypted like the real carrier. */
  sendMessage(message: RemoteMessage): void {
    if (this.messageHandler === undefined) return
    for (const frame of this.outgoing.encode(encodeMessage(message))) {
      this.messageHandler(this.hostNoise.encrypt(frame))
    }
  }

  sendStreamFrame(streamId: string, value: unknown): void {
    this.sendMessage(createEvent('harness.remote.frame', { streamId, hasValue: true, value }))
  }

  closeStream(streamId: string, reason: 'completed' | 'failed' = 'completed'): void {
    this.sendMessage(createEvent('harness.remote.stream.closed', { streamId, reason }))
  }

  private handleHostMessage(message: RemoteMessage): void {
    if (message.type !== 'rpc.request') return
    const payload = message.payload as { method: string; params: unknown }
    this.received.push(payload.method)
    if (payload.method === 'harness.remote.stream.open') {
      const params = payload.params as { streamId: string; endpoint: string; payload: { args?: unknown } }
      this.sendMessage(createRpcResponse(message.id, { ok: true, value: null }))
      queueMicrotask(() => this.openStream(params.streamId, params.endpoint))
      return
    }
    if (payload.method === 'harness.remote.stream.close') {
      this.sendMessage(createRpcResponse(message.id, { ok: true, value: null }))
      return
    }
    const result = this.server(this, payload.method, payload.params)
    this.sendMessage(createRpcResponse(message.id, result))
  }

  streamIdFor(endpoint: string): string {
    return [...this.streams.entries()].find(([, value]) => value === endpoint)?.[0] ?? ''
  }

  private openStream(streamId: string, endpoint: string): void {
    this.streams.set(streamId, endpoint)
    if (endpoint === '$events') {
      this.clientId = 'client-events-1'
      this.sendStreamFrame(streamId, { type: 'ready', clientId: this.clientId, host: { home: '/home/test' } })
      return
    }
    if (endpoint === 'session/control') {
      this.sendStreamFrame(streamId, { type: 'baseline', value: { projections: {} } })
      return
    }
    if (endpoint === 'workspace/follow') {
      this.sendStreamFrame(streamId, {
        type: 'baseline',
        value: {
          items: [{ workspaceId: 'ws-1', path: '/tmp/deck-demo', title: 'deck-demo', sessionIds: ['session-1'], createdAt: '', updatedAt: '' }],
          archivedSessionIds: [],
          pinnedSessionIds: [],
        },
      })
      return
    }
    if (endpoint === 'session/follow') {
      this.sendStreamFrame(streamId, {
        type: 'snapshot',
        cursor: 12,
        hasMore: false,
        records: [
          {
            type: 'event',
            event: {
              type: 'user/message',
              seq: 10,
              time: Date.now() - 5_000,
              data: { message: { id: 'u-1', source: { kind: 'user' }, content: [{ type: 'text', text: '你好，Deck' }] } },
            },
          },
          {
            type: 'event',
            event: {
              type: 'assistant/message',
              seq: 11,
              time: Date.now() - 4_000,
              data: { message: { id: 'a-1', content: [{ type: 'text', text: '第一段历史回答' }] } },
            },
          },
        ],
        projections: { asOfSeq: 12, values: { title: '演示会话' } },
      })
    }
  }

  /** Emit a live assistant chunk on the followed session. */
  emitAssistantChunk(streamId: string, turn: number, step: number, text: string): void {
    this.sendStreamFrame(streamId, {
      type: 'event',
      event: {
        type: 'assistant/chunk',
        seq: 13,
        time: Date.now(),
        data: { turn, step, chunk: { type: 'text-delta', text } },
      },
    })
  }

  emitWaterfall(streamId: string): void {
    this.sendStreamFrame(streamId, {
      type: 'waterfall',
      event: 'approval/request',
      eventId: 'evt-approval-1',
      agentId: 'session-1',
      request: { toolName: 'bash', reason: '需要在工作区执行命令' },
    })
  }

}

const SESSIONS = [
  {
    sessionId: 'session-1',
    updatedAt: Date.now() - 60_000,
    running: true,
    blank: false,
    title: '演示会话',
    cwd: '/tmp/deck-demo',
  },
]

describe('Deck browser client stack over the real Remote wire contract', () => {
  let cleanup: (() => Promise<void>) | undefined

  afterEach(async () => {
    await cleanup?.()
    cleanup = undefined
  })

  it('completes Noise IK, probes capabilities, lists sessions and streams a transcript', async () => {
    const client = generateKeyPair()
    const host = generateKeyPair()
    const clientDeviceId = crypto.randomUUID()
    const hostDeviceId = crypto.randomUUID()

    const wire = new FakeHostWire(
      { deviceId: hostDeviceId, privateKey: host.privateKey, publicKey: host.publicKey },
      { deviceId: clientDeviceId, identityKey: client.publicKey },
      (_wire, method, params) => {
        if (method === 'harness.transport.describe') {
          return {
            v: 1,
            capabilities: ['harness.remote.v3', 'harness.api.v1', 'transport.relay', 'harness.remote.stream.transfer.v1'],
            sessionFormat: 3,
          }
        }
        if (method === 'harness.remote.call') {
          const { endpoint, payload } = params as { endpoint: string; payload: { args?: unknown } }
          if (endpoint === 'session/list') return { ok: true, value: { items: SESSIONS } }
          if (endpoint === 'workspace/list') return { ok: true, value: { items: [{ workspaceId: 'ws-1', path: '/tmp/deck-demo', title: 'deck-demo', sessionIds: ['session-1'], createdAt: '', updatedAt: '' }], archivedSessionIds: [] } }
          if (endpoint === 'session/modelCatalog') return {
            ok: true,
            value: {
              default: { provider: 'deepseek', model: 'deepseek-flash' },
              routableProviders: ['deepseek'],
              groups: [{ id: 'deepseek', name: 'DeepSeek', models: [{ id: 'deepseek-flash', name: 'Flash' }] }],
              failures: [],
            },
          }
          if (endpoint === 'session/page') return { ok: true, value: { records: [], hasMore: false } }
          if (endpoint === 'session/prompt') return { ok: true, value: { accepted: true } }
          if (endpoint === '$events/result') return { ok: true, value: null }
          return { ok: false, error: { code: 'METHOD_NOT_FOUND', message: `unknown endpoint ${endpoint}`, details: {} } }
        }
        return { ok: false, error: { code: 'METHOD_NOT_FOUND', message: method, details: {} } }
      },
    )
    const secure = new SecureTransport(
      wire,
      { deviceId: clientDeviceId, privateKey: client.privateKey, publicKey: client.publicKey },
      { deviceId: hostDeviceId, identityKey: host.publicKey },
    )
    const core = new RemoteClientCore(secure, 8_000)
    await core.connect()
    expect(secure.getStats().mode).toBe('Relay')

    const features = await probeRemoteHostFeatures(core)
    expect(features.remoteGateway).toBe(true)
    expect(features.sessionFormat).toBe(3)

    const frames: HarnessClientFrame[] = []
    const alpha = new HarnessAlphaClient(
      core,
      { capabilities: features.capabilities, sessionFormat: 3 },
      frame => frames.push(frame),
    )
    alpha.start()

    const sessions = await alpha.sessionList()
    expect(sessions).toHaveLength(1)
    expect(sessions[0]?.title).toBe('演示会话')

    const workspaces = await alpha.workspaceList()
    expect(workspaces.items[0]?.workspaceId).toBe('ws-1')

    const models = await alpha.sessionModels('session-1')
    expect(models.current.model).toBe('deepseek-flash')

    const page = await alpha.sessionHistory('session-1')
    const items = foldHistory(page.events as never, 'session-1')
    expect(items.map(item => item.kind === 'message' ? `${item.role}:${item.text}` : item.kind)).toEqual([
      'user:你好，Deck',
      'assistant:第一段历史回答',
    ])

    // Live streaming chunk on the follow stream flows into the reducer.
    const followId = wire.streamIdFor('session/follow')
    expect(followId).not.toBe('')
    wire.emitAssistantChunk(followId, 3, 1, '流式增量')
    await tick()

    const live = frames
      .filter(frame => frame.payload.type === 'session/event')
      .map(frame => frame.payload.event as never)
    const streamed = live.reduce((items, event) => applyEvent(items, event, 'session-1'), items)
    const streamingMessage = streamed.find(item => item.kind === 'message' && item.streaming === true)
    expect(streamingMessage?.kind === 'message' ? streamingMessage.text : '').toContain('流式增量')

    // Approval waterfall arrives as an interactive frame.
    wire.emitWaterfall(wire.streamIdFor('$events'))
    await tick()
    const approval = frames.find(frame => frame.payload.type === 'approval/requested')
    expect(approval).toBeDefined()
    const approvals = applyApprovalRequest([], approval!.payload, approval!.rpcId)
    expect(approvals[0]?.kind).toBe('approval')
    expect(approvals[0]?.kind === 'approval' ? approvals[0].toolName : '').toBe('bash')

    // Approving routes an event result back over the same secure channel.
    await alpha.respondApproval(approvals[0]!.kind === 'approval' ? approvals[0]!.frameRpcId : '', 'session-1', 'evt-approval-1', 'allowed-once')
    expect(wire.received).toContain('harness.remote.call')

    // Prompting the Host is a plain RPC on the business channel.
    await alpha.sessionPrompt('session-1', '请继续')
    expect(wire.received).toContain('harness.remote.call')

    await alpha.close(false)
    await core.close()
    cleanup = async () => undefined
  }, 20_000)

  it('rejects a Host static key that does not match the pinned identity', async () => {
    const client = generateKeyPair()
    const host = generateKeyPair()
    const impostor = generateKeyPair()
    const clientDeviceId = crypto.randomUUID()
    const hostDeviceId = crypto.randomUUID()
    const wire = new FakeHostWire(
      { deviceId: hostDeviceId, privateKey: host.privateKey, publicKey: host.publicKey },
      { deviceId: clientDeviceId, identityKey: client.publicKey },
      () => ({ ok: false, error: { code: 'METHOD_NOT_FOUND', message: 'x', details: {} } }),
    )
    const secure = new SecureTransport(
      wire,
      { deviceId: clientDeviceId, privateKey: client.privateKey, publicKey: client.publicKey },
      { deviceId: hostDeviceId, identityKey: impostor.publicKey },
    )
    const core = new RemoteClientCore(secure, 5_000)
    await expect(core.connect()).rejects.toThrow()
  })
})

function tick(): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, 30))
}

