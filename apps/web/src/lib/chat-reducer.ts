import { isImageMediaType } from './attachments'
import type {
  ChatApproval,
  ChatFileAttachment,
  ChatImage,
  ChatItem,
  ChatMessage,
  ChatQuestion,
  ChatTool,
  QuestionItem,
} from './types'

type Rec = Record<string, unknown>

export interface RawEvent {
  type: string
  seq?: number
  time?: number
  data?: Rec
}

export interface RawHistoryEntry {
  event: RawEvent
  view?: { for: 'call' | 'result'; view: unknown }
}

/**
 * Deck's transcript projection. It intentionally keeps only the information the
 * console renders (text, reasoning, tool activity, interactive requests) instead
 * of reproducing the native mobile data model.
 */
function isRec(value: unknown): value is Rec {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function textOf(data: Rec): string {
  const message = isRec(data.message) ? data.message : data
  const content = Array.isArray(message.content) ? message.content : []
  return content.flatMap(block => isRec(block) && block.type === 'text' && typeof block.text === 'string' ? [block.text] : []).join('\n')
}

function reasoningOf(data: Rec): string {
  const message = isRec(data.message) ? data.message : data
  const content = Array.isArray(message.content) ? message.content : []
  return content.flatMap(block => isRec(block) && block.type === 'reasoning' && typeof block.text === 'string' ? [block.text] : []).join('\n')
}

function numberOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

const INLINE_IMAGE_URL = /^data:image\/(?:png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+={0,2}$/u

/**
 * User prompts persist image/file blocks next to text. The console keeps them
 * so a refreshed transcript still shows what was attached, not just the text.
 */
function messageImages(data: Rec): ChatImage[] {
  const message = isRec(data.message) ? data.message : data
  const content = Array.isArray(message.content) ? message.content : []
  const blocks = content.flatMap(block => isRec(block) && block.type === 'tool-result' && Array.isArray(block.content)
    ? block.content
    : [block])
  const images: ChatImage[] = []
  const seen = new Set<string>()
  for (const [index, block] of blocks.entries()) {
    if (!isRec(block) || block.type !== 'image') continue
    const attachment = isRec(block.attachment) ? block.attachment : {}
    const attachmentId = str(block.attachmentId) ?? str(attachment.attachmentId)
    const mediaType = str(block.mediaType) ?? str(block.mimeType) ?? str(attachment.mediaType) ?? str(attachment.mimeType)
    const data = str(block.data) ?? str(attachment.data)
    const url = str(block.url) ?? str(block.uri) ?? str(attachment.url) ?? str(attachment.uri)
    const inlineUrl = url !== undefined && INLINE_IMAGE_URL.test(url) ? url : undefined
    const base64 = data !== undefined && mediaType !== undefined && isImageMediaType(mediaType) ? data : undefined
    if (attachmentId === undefined && inlineUrl === undefined && base64 === undefined) continue
    const name = str(block.name) ?? str(attachment.name) ?? str(attachment.fileName)
    const bytes = numberOf(block.bytes) ?? numberOf(attachment.bytes) ?? numberOf(attachment.size)
    const width = numberOf(block.width) ?? numberOf(attachment.width)
    const height = numberOf(block.height) ?? numberOf(attachment.height)
    const key = attachmentId ?? `${index}:${name ?? ''}:${bytes ?? ''}`
    if (seen.has(key)) continue
    seen.add(key)
    images.push({
      ...(attachmentId === undefined ? {} : { attachmentId }),
      ...(name === undefined ? {} : { name }),
      ...(mediaType === undefined ? {} : { mediaType }),
      ...(bytes === undefined ? {} : { bytes }),
      ...(width === undefined ? {} : { width }),
      ...(height === undefined ? {} : { height }),
      ...(inlineUrl === undefined ? {} : { url: inlineUrl }),
      ...(base64 === undefined ? {} : { data: base64 }),
    })
  }
  return images
}

function messageFiles(data: Rec): ChatFileAttachment[] {
  const message = isRec(data.message) ? data.message : data
  const content = Array.isArray(message.content) ? message.content : []
  const files: ChatFileAttachment[] = []
  const seen = new Set<string>()
  for (const block of content) {
    if (!isRec(block) || block.type !== 'file') continue
    const attachment = isRec(block.attachment) ? block.attachment : {}
    const name = str(block.name) ?? str(attachment.name) ?? str(attachment.fileName)
    if (name === undefined) continue
    const attachmentId = str(block.attachmentId) ?? str(attachment.attachmentId)
    const bytes = numberOf(block.bytes) ?? numberOf(attachment.bytes) ?? numberOf(attachment.size)
    const mediaType = str(block.mediaType) ?? str(attachment.mediaType) ?? str(attachment.mimeType)
    const key = attachmentId ?? name
    if (seen.has(key)) continue
    seen.add(key)
    files.push({
      name,
      ...(attachmentId === undefined ? {} : { attachmentId }),
      ...(bytes === undefined ? {} : { bytes }),
      ...(mediaType === undefined ? {} : { mediaType }),
    })
  }
  return files
}

function messageIdOf(data: Rec): string | undefined {
  const message = isRec(data.message) ? data.message : data
  return str(message.id)
}

function isHumanUser(data: Rec): boolean {
  const message = isRec(data.message) ? data.message : data
  const source = isRec(message.source) ? message.source : undefined
  return source?.kind === 'user'
}

function replyGroup(data: Rec): string | undefined {
  const turn = data.turn
  return typeof turn === 'string' || typeof turn === 'number' ? String(turn) : undefined
}

function stepKey(event: RawEvent): string {
  const data = isRec(event.data) ? event.data : {}
  const part = (value: unknown) => typeof value === 'string' || typeof value === 'number' ? String(value) : '?'
  return `${part(data.turn)}:${part(data.step)}`
}

function eventTime(event: RawEvent): number {
  return typeof event.time === 'number' ? event.time : Date.now()
}

function visible(text: string): boolean {
  return text.replace(/[\s\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/gu, '').length > 0
}

export function foldHistory(entries: RawHistoryEntry[], sessionId: string): ChatItem[] {
  let items: ChatItem[] = []
  for (const entry of entries) items = applyEvent(items, entry.event, sessionId, entry.view)
  return items
}

export function applyEvent(items: ChatItem[], event: RawEvent, sessionId: string, view?: RawHistoryEntry['view']): ChatItem[] {
  const data = isRec(event.data) ? event.data : {}
  if (event.type === 'user/message') {
    if (!isHumanUser(data)) return items
    const text = textOf(data)
    const images = messageImages(data)
    const files = messageFiles(data)
    const id = messageIdOf(data) ?? `user:${event.seq ?? eventTime(event)}`
    if ((!visible(text) && images.length === 0 && files.length === 0) || items.some(item => item.id === id)) return items
    return [...items, {
      kind: 'message',
      id,
      sessionId,
      role: 'user',
      text,
      createdAt: eventTime(event),
      ...(images.length === 0 ? {} : { images }),
      ...(files.length === 0 ? {} : { files }),
    }]
  }
  if (event.type === 'assistant/message') {
    const text = textOf(data)
    const reasoning = reasoningOf(data)
    const id = messageIdOf(data) ?? `assistant:${event.seq ?? eventTime(event)}`
    const key = `stream:${stepKey(event)}`
    let streamIndex = items.findIndex(item => item.kind === 'message' && item.id === key)
    if (streamIndex < 0 && replyGroup(data) === undefined) {
      // A final assistant message that omits turn/step still closes the active
      // streaming row instead of duplicating it.
      for (let index = items.length - 1; index >= 0; index -= 1) {
        const candidate = items[index]
        if (candidate?.kind === 'message' && candidate.streaming === true) { streamIndex = index; break }
      }
    }
    const streamed = streamIndex >= 0 ? items[streamIndex] as ChatMessage : undefined
    const finalText = visible(text) ? text : streamed?.text ?? ''
    const finalReasoning = visible(reasoning) ? reasoning : streamed?.reasoning
    if (!visible(finalText) && !visible(finalReasoning ?? '')) {
      return streamIndex >= 0 ? items.filter((_, index) => index !== streamIndex) : items
    }
    const message: ChatMessage = {
      kind: 'message',
      id,
      sessionId,
      role: 'assistant',
      text: finalText,
      createdAt: eventTime(event),
      ...(finalReasoning === undefined ? {} : { reasoning: finalReasoning }),
      ...(replyGroup(data) === undefined ? {} : { replyGroup: replyGroup(data) }),
    }
    if (streamIndex >= 0) return items.map((item, index) => index === streamIndex ? message : item)
    if (items.some(item => item.id === id)) return items
    return [...items, message]
  }
  if (event.type === 'assistant/chunk') {
    const chunk = isRec(data.chunk) ? data.chunk : {}
    if (chunk.type !== 'text-delta' && chunk.type !== 'reasoning-delta') return items
    const delta = typeof chunk.text === 'string' ? chunk.text : ''
    if (!visible(delta)) return items
    const key = `stream:${stepKey(event)}`
    const index = items.findIndex(item => item.kind === 'message' && item.id === key)
    if (index < 0) {
      const message: ChatMessage = {
        kind: 'message',
        id: key,
        sessionId,
        role: 'assistant',
        text: chunk.type === 'text-delta' ? delta : '',
        createdAt: eventTime(event),
        streaming: true,
        ...(chunk.type === 'reasoning-delta' ? { reasoning: delta } : {}),
        ...(replyGroup(data) === undefined ? {} : { replyGroup: replyGroup(data) }),
      }
      return [...items, message]
    }
    return items.map((item, itemIndex) => {
      if (itemIndex !== index || item.kind !== 'message') return item
      return chunk.type === 'reasoning-delta'
        ? { ...item, reasoning: `${item.reasoning ?? ''}${delta}`, streaming: true }
        : { ...item, text: `${item.text}${delta}`, streaming: true }
    })
  }
  if (event.type === 'tool/call' || event.type === 'tool/result') {
    return applyTool(items, data, sessionId, event.type === 'tool/call' ? 'running' : 'finished', view, event)
  }
  if (event.type === 'turn/end') {
    return items.map(item => {
      if (item.kind === 'message' && item.streaming) return { ...item, streaming: false }
      if (item.kind === 'tool' && item.state === 'running') return { ...item, state: 'failed' }
      if (item.kind === 'approval' && item.outcome === undefined) return { ...item, outcome: 'unavailable' }
      if (item.kind === 'question' && item.outcome === undefined) return { ...item, outcome: 'cancelled' }
      return item
    })
  }
  return items
}

function applyTool(
  items: ChatItem[],
  data: Rec,
  sessionId: string,
  state: 'running' | 'finished',
  view: RawHistoryEntry['view'] | undefined,
  event: RawEvent,
): ChatItem[] {
  const message = isRec(data.message) ? data.message : {}
  const source = isRec(message.source) ? message.source : {}
  const id = str(source.callId) ?? str(data.callId) ?? str(data.id) ?? `tool:${event.seq ?? eventTime(event)}`
  const expectedView = state === 'running' ? 'call' : 'result'
  const viewValue = view?.for === expectedView && isRec(view.view) ? view.view : undefined
  const name = str(viewValue?.title) ?? str(data.name) ?? str(data.toolName) ?? 'Tool'
  const argumentsText = str(data.arguments) ?? str(data.argumentsDelta) ?? ''
  const summary = str(viewValue?.description) ?? str(viewValue?.cwd) ?? str(data.summary)
  const failed = state === 'finished' && isToolFailed(data)
  const detail = state === 'finished' ? resultDetail(viewValue, data) : callDetail(viewValue, argumentsText)
  const existing = items.find(item => item.id === id)
  if (existing?.kind === 'tool') {
    return items.map(item => item.id === id && item.kind === 'tool'
      ? {
          ...item,
          toolName: name === 'Tool' ? item.toolName : name,
          ...(summary === undefined ? {} : { summary }),
          ...(detail === undefined ? {} : { detail }),
          state: failed ? 'failed' : state,
        }
      : item)
  }
  const tool: ChatTool = {
    kind: 'tool',
    id,
    sessionId,
    toolName: name,
    state: failed ? 'failed' : state,
    createdAt: eventTime(event),
    ...(argumentsText.length > 0 ? { arguments: argumentsText } : {}),
    ...(summary === undefined ? {} : { summary }),
    ...(detail === undefined ? {} : { detail }),
    ...(replyGroup(data) === undefined ? {} : { replyGroup: replyGroup(data) }),
  }
  return [...items, tool]
}

function isToolFailed(data: Rec): boolean {
  const message = isRec(data.message) ? data.message : {}
  const source = isRec(message.source) ? message.source : {}
  if (data.isError === true || source.isError === true) return true
  const content = Array.isArray(message.content) ? message.content : []
  return content.some(block => isRec(block) && block.isError === true)
}

function callDetail(view: Rec | undefined, argumentsText: string): string | undefined {
  if (view !== undefined) {
    if (view.card === 'terminal') {
      const cwd = str(view.cwd)
      const command = str(view.title)
      return [cwd === undefined ? undefined : `cwd: ${cwd}`, command === undefined ? undefined : `$ ${command}`]
        .filter((value): value is string => value !== undefined).join('\n') || undefined
    }
    if (view.card === 'diff' && Array.isArray(view.diffs)) {
      return view.diffs.flatMap(diff => {
        if (!isRec(diff)) return []
        const path = str(diff.path) ?? '文件'
        const next = str(diff.newText) ?? ''
        return [`文件: ${path}`, next.slice(0, 8_000)]
      }).join('\n\n').slice(0, 16_000) || undefined
    }
    if (view.card === 'generic') {
      const raw = view.rawInput
      if (raw !== undefined) return pretty(raw).slice(0, 16_000)
    }
  }
  return prettyJson(argumentsText)?.slice(0, 16_000)
}

function resultDetail(view: Rec | undefined, data: Rec): string | undefined {
  if (view !== undefined) {
    if (view.card === 'terminal' && typeof view.output === 'string') return view.output.slice(0, 16_000)
    if (Array.isArray(view.lines)) {
      const lines = view.lines.flatMap(line => isRec(line) && typeof line.text === 'string' ? [line.text] : [])
      if (lines.length > 0) return lines.join('\n').slice(0, 16_000)
    }
    if (Array.isArray(view.paths)) return view.paths.filter((path): path is string => typeof path === 'string').join('\n').slice(0, 16_000)
    if (typeof view.content === 'string') return view.content.slice(0, 16_000)
    if (view.rawOutput !== undefined) return pretty(view.rawOutput).slice(0, 16_000)
  }
  const message = isRec(data.message) ? data.message : {}
  const content = Array.isArray(message.content) ? message.content : []
  const text = content.flatMap(block => {
    if (!isRec(block)) return []
    if (block.type === 'text' && typeof block.text === 'string') return [block.text]
    if (block.type === 'tool-result' && Array.isArray(block.content)) {
      return block.content.flatMap(inner => isRec(inner) && typeof inner.text === 'string' ? [inner.text] : [])
    }
    return []
  }).join('\n')
  return text.length > 0 ? text.slice(0, 16_000) : undefined
}

function prettyJson(value: string): string | undefined {
  if (value.length === 0) return undefined
  try {
    return JSON.stringify(JSON.parse(value), null, 2)
  } catch {
    return value
  }
}

function pretty(value: unknown): string {
  if (typeof value === 'string') return value
  try {
    return JSON.stringify(value, null, 2)
  } catch {
    return String(value)
  }
}

export function applyApprovalRequest(items: ChatItem[], payload: Rec, frameRpcId: string): ChatItem[] {
  const approvalId = str(payload.approvalId)
  const sessionId = str(payload.sessionId)
  if (approvalId === undefined || sessionId === undefined) return items
  const id = `approval:${approvalId}`
  const existing = items.find(item => item.id === id)
  if (existing?.kind === 'approval' && (existing.outcome === 'allowed-once' || existing.outcome === 'rejected')) return items
  const approval: ChatApproval = {
    kind: 'approval',
    id,
    sessionId,
    approvalId,
    frameRpcId,
    toolName: str(payload.toolName) ?? 'Harness 工具',
    createdAt: Date.now(),
    ...(str(payload.reason) === undefined ? {} : { reason: str(payload.reason) }),
  }
  return existing === undefined
    ? [...items, approval]
    : items.map(item => item.id === id ? { ...approval, createdAt: item.createdAt } : item)
}

export function applyApprovalResolved(items: ChatItem[], payload: Rec): ChatItem[] {
  const approvalId = str(payload.approvalId)
  const outcome = str(payload.outcome)
  if (approvalId === undefined || outcome === undefined) return items
  return items.map(item => item.kind === 'approval' && item.approvalId === approvalId
    ? { ...item, outcome: outcome as ChatApproval['outcome'] }
    : item)
}

export function applyQuestionRequest(items: ChatItem[], payload: Rec, frameRpcId: string): ChatItem[] {
  const sessionId = str(payload.sessionId)
  const rawQuestions = Array.isArray(payload.questions) ? payload.questions : []
  if (sessionId === undefined || rawQuestions.length === 0) return items
  const questions: QuestionItem[] = rawQuestions.flatMap(raw => {
    if (!isRec(raw)) return []
    const options = Array.isArray(raw.options)
      ? raw.options.flatMap(option => {
          if (!isRec(option)) return []
          const label = str(option.label) ?? str(option.name) ?? str(option.value)
          if (label === undefined) return []
          return [{
            id: str(option.id) ?? label,
            label,
            ...(str(option.description) === undefined ? {} : { description: str(option.description) }),
          }]
        })
      : []
    const id = str(raw.id) ?? 'q'
    const question = str(raw.question) ?? str(raw.header) ?? str(raw.prompt) ?? str(raw.title)
    if (question === undefined) return []
    return [{
      id,
      question,
      ...(str(raw.header) === undefined ? {} : { header: str(raw.header) }),
      ...(options.length === 0 ? {} : { options }),
      ...(raw.multiSelect === true || raw.multi_select === true ? { multiSelect: true } : {}),
    }]
  })
  if (questions.length === 0) return items
  const id = `question:${frameRpcId || questions[0]!.id}`
  const existing = items.find(item => item.id === id)
  const question: ChatQuestion = {
    kind: 'question',
    id,
    sessionId,
    frameRpcId,
    questions,
    createdAt: Date.now(),
  }
  if (existing === undefined) return [...items, question]
  if (existing.kind === 'question' && (existing.outcome === 'answered' || existing.outcome === 'queued')) return items
  return items.map(item => item.id === id ? { ...question, createdAt: item.createdAt } : item)
}

export function applyQuestionResolved(items: ChatItem[], payload: Rec): ChatItem[] {
  const questionRpcId = str(payload.questionRpcId)
  const outcome = str(payload.outcome)
  if (questionRpcId === undefined || outcome === undefined) return items
  return items.map(item => item.kind === 'question' && item.frameRpcId === questionRpcId
    ? { ...item, outcome: outcome === 'answered' ? 'answered' : outcome === 'queued' ? 'queued' : 'cancelled' }
    : item)
}

/** Locally insert the user's own bubble before the Host echo arrives. */
export function appendLocalUser(
  items: ChatItem[],
  sessionId: string,
  id: string,
  text: string,
  attachments?: { images?: ChatImage[]; files?: ChatFileAttachment[] },
): ChatItem[] {
  if (items.some(item => item.id === id)) return items
  const message: ChatMessage = {
    kind: 'message',
    id,
    sessionId,
    role: 'user',
    text,
    createdAt: Date.now(),
    ...(attachments?.images === undefined || attachments.images.length === 0 ? {} : { images: attachments.images }),
    ...(attachments?.files === undefined || attachments.files.length === 0 ? {} : { files: attachments.files }),
  }
  return [...items, message]
}

export function mergeTranscripts(base: ChatItem[], live: ChatItem[]): ChatItem[] {
  if (live.length === 0) return base
  const byId = new Map(base.map(item => [item.id, item]))
  for (const item of live) {
    const existing = byId.get(item.id)
    if (existing === undefined) {
      byId.set(item.id, item)
      continue
    }
    byId.set(item.id, { ...existing, ...item } as ChatItem)
  }
  return [...byId.values()]
}
