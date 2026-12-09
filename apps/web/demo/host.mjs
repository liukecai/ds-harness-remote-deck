#!/usr/bin/env node
/**
 * DEMO ONLY — a scripted Host peer for evaluating the Deck console.
 *
 * It registers a `role=host` device on the configured Remote Server, keeps a
 * real Control WebSocket online, performs real Noise IK handshakes and answers
 * the same Remote RPCs a Harness Host would, with canned session data. Anything
 * you send from the console is acknowledged and answered by this script; it
 * never touches a real Harness or the local filesystem.
 *
 * Usage (from apps/web):
 *   node --env-file=.local/deck.env demo/host.mjs
 *
 * Env: DECK_SERVER_URL (default http://127.0.0.1:8080), DSH_SERVER_ACCOUNT,
 * DSH_SERVER_PASSWORD, DECK_DEMO_HOST_NAME, DECK_DEMO_STATE (identity file).
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { WebSocket } from 'ws'
import {
  NoiseIkSession,
  createNoisePrologue,
  fromBase64Url,
  toBase64Url,
  generateKeyPair,
} from '@dsh-remote/crypto'
import {
  PROTOCOL_VERSION,
  SecureMessageCodec,
  createRpcResponse,
  createEvent,
  decodeMessage,
  encodeMessage,
} from '@dsh-remote/protocol'

const serverUrl = (process.env.DECK_SERVER_URL ?? 'http://127.0.0.1:8080').replace(/\/+$/, '')
const account = process.env.DSH_SERVER_ACCOUNT ?? ''
const password = process.env.DSH_SERVER_PASSWORD ?? ''
const statePath = process.env.DECK_DEMO_STATE ?? new URL('../.local/demo-host-identity.json', import.meta.url).pathname
const hostName = process.env.DECK_DEMO_HOST_NAME ?? 'Deck Demo · Harness'
if (account === '' || password === '') {
  console.error('[demo-host] DSH_SERVER_ACCOUNT / DSH_SERVER_PASSWORD are required.')
  process.exit(1)
}

const api = async (path, options = {}) => {
  const response = await fetch(`${serverUrl}/api/v1${path}`, options)
  const body = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(`${path} -> HTTP ${response.status} ${body?.error?.code ?? ''}`)
  return body
}
const json = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json', Origin: serverUrl }, body: JSON.stringify(body) })

// ---------------------------------------------------------------------------
// Identity: a stable host device for this demo script.
// ---------------------------------------------------------------------------
async function ensureIdentity() {
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'))
  } catch {
    const keys = generateKeyPair()
    const identity = {
      deviceId: randomUUID(),
      name: hostName,
      platform: 'darwin',
      identityKey: keys.publicKey,
      privateKey: keys.privateKey,
    }
    mkdirSync(dirname(statePath), { recursive: true })
    writeFileSync(statePath, JSON.stringify(identity, null, 2), { mode: 0o600 })
    return identity
  }
}

async function ensureDeviceToken(identity) {
  const login = await api('/auth/login', json({ email: account, password }))
  const tokens = await api('/devices/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: serverUrl, Authorization: `Bearer ${login.token}` },
    body: JSON.stringify({
      v: 1,
      device: {
        deviceId: identity.deviceId,
        name: identity.name,
        role: 'host',
        platform: identity.platform,
        identityKey: identity.identityKey,
        clientVersion: '0.1.0-demo',
        harnessVersion: '0.2.2-demo',
      },
    }),
  })
  return tokens.accessToken
}

// ---------------------------------------------------------------------------
// Canned Harness state
// ---------------------------------------------------------------------------
const WORKSPACE = { workspaceId: 'ws-demo-01', path: '/Users/demo/studio', title: 'studio', sessionIds: ['demo-session-1', 'demo-session-2'], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() }
const demoImageLimits = {
  maxImageBytes: 8 * 1024 * 1024,
  maxImagesPerMessage: 4,
  maxMessageImageBytes: 32 * 1024 * 1024,
  maxImageDimension: 8192,
  maxImagePixels: 16_000_000,
  mediaTypes: ['image/png', 'image/jpeg', 'image/webp', 'image/gif'],
}
const sessions = [
  { sessionId: 'demo-session-1', updatedAt: Date.now() - 120_000, running: false, blank: false, title: '重构远程控制台的连接层', cwd: '/Users/demo/studio', agentPreset: 'code', projections: { values: { imageLimits: demoImageLimits } } },
  { sessionId: 'demo-session-2', updatedAt: Date.now() - 3_600_000, running: false, blank: false, title: '给 Deck 做移动端适配', cwd: '/Users/demo/studio', agentPreset: 'code', projections: { values: { imageLimits: demoImageLimits } } },
]
/** Demo-only staged attachments: receiptId -> bytes. Never written to disk. */
const demoUploads = new Map()
let history = [
  { type: 'event', event: { type: 'user/message', seq: 1, time: Date.now() - 300_000, data: { message: { id: 'm-user-1', source: { kind: 'user' }, content: [{ type: 'text', text: '把远程连接改成 LAN → P2P → TURN → Relay 的自动择优，并保留断线重连。' }] } } } },
  { type: 'event', event: { type: 'assistant/message', seq: 2, time: Date.now() - 290_000, data: { message: { id: 'm-assistant-1', content: [{ type: 'reasoning', text: '先确认 AdaptiveTransport 的竞速策略，再接入 SecureTransport 的 Noise 握手。' }, { type: 'text', text: '已把连接层拆成三段：控制通道、加密通道、Harness 业务通道。先跑一轮 relay 回归，再开启 WebRTC 竞速。' }] } } } },
  { type: 'event', event: { type: 'tool/call', seq: 3, time: Date.now() - 285_000, data: { turn: 1, step: 1, message: { source: { callId: 'call-1' } }, name: 'bash', arguments: JSON.stringify({ command: 'pnpm --filter @dsh-remote/client-core test' }) } } },
  { type: 'event', event: { type: 'tool/result', seq: 4, time: Date.now() - 280_000, data: { turn: 1, step: 1, message: { source: { callId: 'call-1' }, content: [{ type: 'text', text: 'Test Files  6 passed (6)' }] } } } },
  { type: 'event', event: { type: 'assistant/message', seq: 5, time: Date.now() - 275_000, data: { message: { id: 'm-assistant-2', content: [{ type: 'text', text: '回归通过：relay 握手、重放保护、计数器顺序都正常。下一步建议在真实手机网络下验证回退耗时。' }] } } } },
]
let seq = 6

const models = {
  default: { provider: 'deepseek', model: 'deepseek-flash' },
  routableProviders: ['deepseek'],
  groups: [
    { id: 'deepseek', name: 'DeepSeek', models: [
      { id: 'deepseek-flash', name: 'DeepSeek Flash', description: '快速响应', reasoning: { efforts: [{ id: 'low', name: '低' }, { id: 'high', name: '高' }], defaultEffort: 'low' } },
      { id: 'deepseek-pro', name: 'DeepSeek Pro', description: '复杂任务' },
    ] },
  ],
  failures: [],
}

// ---------------------------------------------------------------------------
// Control connection
// ---------------------------------------------------------------------------
const identity = await ensureIdentity()
const accessToken = await ensureDeviceToken(identity)
const wsUrl = `${serverUrl.replace(/^http/, 'ws')}/ws/v1/connect`
const socket = new WebSocket(wsUrl, { headers: { Origin: serverUrl } })
const links = new Map()

socket.on('open', () => {
  console.log(`[demo-host] control channel open (${identity.deviceId.slice(0, 8)}), waiting for hello.ack`)
  sendControl('hello', {
    role: 'host',
    deviceId: identity.deviceId,
    accessToken,
    protocols: [PROTOCOL_VERSION],
    capabilities: ['transport.relay', 'transport.relay.attach'],
    clientVersion: '0.1.0-demo',
    harnessVersion: '0.2.2-demo',
  })
})

socket.on('error', error => console.error('[demo-host] socket error', error.message))
socket.on('close', (code, reason) => {
  console.log(`[demo-host] control channel closed (${code} ${String(reason)}); reconnecting in 3s`)
  setTimeout(() => process.exit(2), 3_000)
})

socket.on('message', raw => {
  let frame
  try { frame = JSON.parse(String(raw)) } catch { return }
  if (frame.type === 'hello.ack') {
    console.log(`[demo-host] hello.ack (server ${frame.payload.serverVersion}); control channel holds presence`)
    setInterval(() => { try { sendControl('ping', { nonce: randomUUID() }) } catch { /* closed */ } }, 20_000)
    return
  }
  if (frame.type === 'ping') { sendControl('pong', frame.payload ?? {}); return }
  if (frame.type === 'connect.incoming') { onIncoming(frame.payload); return }
  if (frame.type === 'secure.handshake') { onHandshake(frame.payload); return }
  if (frame.type === 'relay') { onRelay(frame.payload); return }
  if (frame.type === 'error') console.warn('[demo-host] control error', JSON.stringify(frame.payload).slice(0, 200))
})

function sendControl(type, payload) {
  socket.send(JSON.stringify({ v: PROTOCOL_VERSION, id: randomUUID(), type, timestamp: Date.now(), payload }))
}

function onIncoming(payload) {
  const link = {
    connectionId: payload.connectionId,
    clientDeviceId: payload.clientDeviceId,
    targetDeviceId: payload.clientDeviceId,
    noise: new NoiseIkSession({
      role: 'responder',
      localPrivateKey: identity.privateKey,
      localPublicKey: identity.identityKey,
      remotePublicKey: payload.clientIdentityKey,
      prologue: createNoisePrologue(payload.connectionId, identity.deviceId, payload.clientDeviceId),
    }),
    incoming: new SecureMessageCodec(),
    outgoing: new SecureMessageCodec(),
    counter: 0,
    streams: new Map(),
  }
  links.set(link.connectionId, link)
  console.log(`[demo-host] connect.incoming from ${payload.clientDeviceId.slice(0, 8)}; accepting`)
  sendControl('connect.accepted', { connectionId: link.connectionId, targetDeviceId: link.targetDeviceId })
}

function onHandshake(payload) {
  const link = links.get(payload.connectionId)
  if (link === undefined) return
  link.noise.readHandshake(fromBase64Url(payload.data))
  sendControl('secure.handshake', {
    connectionId: link.connectionId,
    targetDeviceId: link.targetDeviceId,
    step: payload.step + 1,
    data: toBase64Url(link.noise.writeHandshake()),
  })
  console.log('[demo-host] Noise IK handshake complete')
}

function onRelay(payload) {
  const link = links.get(payload.connectionId)
  if (link === undefined) return
  let message
  try {
    const plaintext = link.incoming.decode(link.noise.decrypt(fromBase64Url(payload.ciphertext)))
    if (plaintext === undefined) return
    message = decodeMessage(plaintext)
  } catch (error) {
    console.error('[demo-host] decrypt failed', error.message)
    return
  }
  if (message.type === 'rpc.request') handleRpc(link, message)
}

function sendMessage(link, message) {
  for (const frame of link.outgoing.encode(encodeMessage(message))) {
    const ciphertext = link.noise.encrypt(frame)
    sendControl('relay', {
      connectionId: link.connectionId,
      targetDeviceId: link.targetDeviceId,
      counter: link.counter++,
      ciphertext: toBase64Url(ciphertext),
    })
  }
}

function sendStreamFrame(link, streamId, value) {
  sendMessage(link, createEvent('harness.remote.frame', { streamId, hasValue: true, value }))
}

// ---------------------------------------------------------------------------
// RPC surface
// ---------------------------------------------------------------------------
function handleRpc(link, message) {
  const { method, params } = message.payload
  const reply = result => sendMessage(link, createRpcResponse(message.id, result))
  const ok = value => reply({ ok: true, value })
  if (method === 'harness.transport.describe') {
    reply({ v: 1, capabilities: ['harness.remote.v3', 'harness.api.v1', 'transport.relay', 'harness.remote.stream.transfer.v1'] })
    return
  }
  if (method === 'harness.remote.stream.open') {
    reply({ ok: true, value: null })
    openStream(link, params.streamId, params.endpoint)
    return
  }
  if (method === 'harness.remote.stream.close') {
    link.streams.delete(params.streamId)
    reply({ ok: true, value: null })
    return
  }
  if (method !== 'harness.remote.call') {
    reply({ ok: false, error: { code: 'METHOD_NOT_FOUND', message: method, details: {} } })
    return
  }
  const endpoint = params.endpoint
  const args = params.payload?.args ?? params.payload ?? {}
  if (endpoint === 'session/list') { ok({ items: sessions }); return }
  if (endpoint === 'fileUploads/upload') {
    const request = args.request ?? {}
    const name = typeof request.name === 'string' && request.name.length > 0 ? request.name : 'attachment'
    const data = typeof request.data === 'string' ? request.data : ''
    const bytes = Buffer.from(data, 'base64')
    const receiptId = `sha256:${randomUUID().replace(/-/g, '')}`
    demoUploads.set(receiptId, { name, data, bytes: bytes.length, mediaType: mediaTypeOfName(name) })
    ok({ receiptId, file: { name, bytes: bytes.length } })
    return
  }
  if (endpoint === 'session/attachment') {
    const attachmentId = typeof args.request?.attachmentId === 'string' ? args.request.attachmentId : ''
    const uploaded = demoUploads.get(attachmentId)
    if (uploaded === undefined) { reply({ ok: false, error: { code: 'NOT_FOUND', message: 'attachment', details: {} } }); return }
    ok({ attachment: { attachmentId, name: uploaded.name, bytes: uploaded.bytes, mediaType: uploaded.mediaType }, data: uploaded.data })
    return
  }
  if (endpoint === 'session/modelCatalog') { ok(models); return }
  if (endpoint === 'session/page') { ok({ records: [], hasMore: false }); return }
  if (endpoint === 'session/prompt') { ok({ accepted: true }); simulatePrompt(link, args); return }
  if (endpoint === 'session/cancel') { ok({ accepted: true }); return }
  if (endpoint === 'session/selectModel') { ok({ selected: args.request ?? models.default }); return }
  if (endpoint === '$events/result') { ok(null); onApprovalResult(link, args); return }
  ok(null)
}

function openStream(link, streamId, endpoint) {
  link.streams.set(streamId, endpoint)
  if (endpoint === '$events') {
    sendStreamFrame(link, streamId, { type: 'ready', clientId: 'demo-events', host: { home: '/Users/demo' } })
    return
  }
  if (endpoint === 'session/control') {
    sendStreamFrame(link, streamId, { type: 'baseline', value: { projections: {} } })
    return
  }
  if (endpoint === 'workspace/follow') {
    sendStreamFrame(link, streamId, { type: 'baseline', value: { items: [WORKSPACE], archivedSessionIds: [], pinnedSessionIds: [] } })
    return
  }
  if (endpoint === 'session/follow') {
    sendStreamFrame(link, streamId, {
      type: 'snapshot',
      cursor: seq,
      hasMore: false,
      records: history,
      projections: { asOfSeq: seq, values: { title: sessions[0].title } },
    })
  }
}

function streamIdFor(link, endpoint) {
  return [...link.streams.entries()].find(([, value]) => value === endpoint)?.[0]
}

function emitEvent(link, type, data) {
  const followId = streamIdFor(link, 'session/follow')
  if (followId === undefined) return
  const event = { type, seq: seq++, time: Date.now(), data }
  // Keep the transcript reloadable: the next `session/follow` snapshot replays
  // everything this demo host emitted during the process lifetime.
  history = [...history, { type: 'event', event }]
  sendStreamFrame(link, followId, { type: 'event', event })
}

let pendingPrompt = false
let pendingApproval = undefined
function mediaTypeOfName(name) {
  const extension = name.toLowerCase().match(/\.([a-z0-9]{1,8})$/)?.[1]
  return ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' })[extension] ?? 'application/octet-stream'
}
function echoContent(args) {
  return (args.request?.content ?? []).flatMap(block => {
    if (block?.type === 'text') return [{ type: 'text', text: String(block.text ?? '') }]
    if (block?.type === 'image' && typeof block.data === 'string') {
      // Persist images as opaque attachments (no inline bytes in history) so the
      // console exercises the official `session/attachment` preview path.
      const attachmentId = `sha256:${randomUUID().replace(/-/g, '')}${randomUUID().replace(/-/g, '')}`
      const bytes = Buffer.from(block.data, 'base64').length
      const name = typeof block.name === 'string' ? block.name : 'image'
      demoUploads.set(attachmentId, { name, data: block.data, bytes, mediaType: block.mediaType })
      return [{ type: 'image', attachmentId, mediaType: block.mediaType, name, bytes }]
    }
    if (block?.type === 'file' && typeof block.receiptId === 'string') {
      const uploaded = demoUploads.get(block.receiptId)
      return [{
        type: 'file',
        attachment: {
          attachmentId: block.receiptId,
          name: uploaded?.name ?? 'attachment',
          bytes: uploaded?.bytes ?? 0,
          ...(uploaded?.mediaType === undefined ? {} : { mediaType: uploaded.mediaType }),
        },
      }]
    }
    return []
  })
}
function simulatePrompt(link, args) {
  const text = (args.request?.content ?? []).flatMap(block => block.type === 'text' ? [block.text] : []).join(' ')
  if (pendingPrompt) return
  pendingPrompt = true
  emitEvent(link, 'turn/start', { turn: 9, step: 0 })
  emitEvent(link, 'user/message', {
    message: {
      id: `u-${randomUUID()}`,
      source: { kind: 'user', ...(typeof args.request?.requestId === 'string' ? { rpcId: args.request.requestId } : {}) },
      content: echoContent(args),
    },
  })
  const eventsId = streamIdFor(link, '$events')
  if (eventsId !== undefined) {
    const eventId = `approval-${randomUUID()}`
    pendingApproval = { link, eventId }
    sendStreamFrame(link, eventsId, {
      type: 'waterfall',
      event: 'approval/request',
      eventId,
      agentId: 'demo-session-1',
      request: { toolName: 'bash', reason: '需要在工作区运行 `pnpm test` 验证连接层改动。' },
    })
  } else {
    streamAnswer(link, '无法获取事件通道，跳过审批（演示）', 'completed')
  }
}

function streamAnswer(link, closingNote, outcome) {
  emitEvent(link, 'tool/call', {
    turn: 9, step: 2,
    message: { source: { callId: 'call-demo' } },
    name: 'bash',
    arguments: JSON.stringify({ command: 'pnpm --filter @dsh-remote/client-core test' }),
  })
  setTimeout(() => {
    emitEvent(link, 'tool/result', {
      turn: 9, step: 2,
      message: {
        source: { callId: 'call-demo' },
        content: [{ type: 'text', text: outcome === 'allowed-once' ? '6 passed · 0 failed（演示输出）' : '已按你的选择跳过命令（演示）' }],
      },
    })
    emitEvent(link, 'user/turn-result', { turn: 9 })
  }, 600)
  const chunks = [
    closingNote,
  ]
  chunks.forEach((chunk, index) => {
    setTimeout(() => {
      emitEvent(link, 'assistant/chunk', { turn: 9, step: 3, chunk: { type: 'text-delta', text: chunk } })
      setTimeout(() => {
        emitEvent(link, 'assistant/message', {
          turn: 9,
          step: 3,
          message: { id: `a-${randomUUID()}`, content: [{ type: 'text', text: chunk }] },
        })
        emitEvent(link, 'turn/end', { turn: 9, reason: { kind: 'completed' } })
        pendingPrompt = false
      }, 350)
    }, 900 + index * 500)
  })
}

function onApprovalResult(link, args) {
  if (pendingApproval === undefined || args.eventId !== pendingApproval.eventId) return
  const outcome = args.outcome?.value
  pendingApproval = undefined
  streamAnswer(link,
    outcome === 'allowed-once'
      ? '已允许这次命令。回归测试 6 项全部通过，Relay 握手与重放保护都正常；接着我会补一轮手机网络下的回退耗时统计。'
      : '已按你的选择拒绝这次命令，连接层改动保持原样；我可以换一个不需要执行 shell 的验证方案。',
    outcome)
}

console.log(`[demo-host] starting against ${serverUrl} as ${identity.name}`)
