import { useEffect, useMemo, useRef, useState } from 'react'
import { useDeck, useEngine } from '../store'
import { Button, Chip, EmptyState, IconButton, Kbd, Spinner, StatusDot } from '../ui/primitives'
import { Markdown } from '../ui/markdown'
import {
  IconArrowDown, IconBolt, IconChat, IconChevronDown, IconChip, IconEye, IconFile, IconLogo,
  IconPalette, IconRefresh, IconSend, IconSpark, IconStop, IconTool,
} from '../ui/icons'
import { relativeTime } from '../lib/engine'
import type { ChatApproval, ChatItem, ChatMessage, ChatQuestion, ChatTool } from '../lib/types'
import type { DeckEngine } from '../lib/engine'
import type { DeckState } from '../lib/types'

const QUICK_PROMPTS = [
  '总结一下当前工作区的状态',
  '查看最近一次测试失败的原因',
  '列出今天修改过的文件',
  '继续上次未完成的任务',
]

/** The transcript + composer surface. */
export function ChatPanel() {
  const state = useDeck()
  const engine = useEngine()
  const activeSessionId = state.activeSessionId
  const session = state.sessions.find(item => item.sessionId === activeSessionId)
  const items = activeSessionId === undefined ? [] : state.chats[activeSessionId] ?? []
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const stickRef = useRef(true)
  const [showJump, setShowJump] = useState(false)

  useEffect(() => {
    const element = scrollRef.current
    if (element === null) return
    if (stickRef.current) element.scrollTop = element.scrollHeight
  }, [items, activeSessionId])

  useEffect(() => {
    // Switching sessions always starts at the newest message.
    stickRef.current = true
    setShowJump(false)
  }, [activeSessionId])

  const onScroll = () => {
    const element = scrollRef.current
    if (element === null) return
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    stickRef.current = distance < 90
    setShowJump(distance > 260)
  }

  const title = session?.title !== undefined && session.title.trim().length > 0
    ? session.title
    : session?.cwd?.split('/').filter(Boolean).slice(-1)[0] ?? '未命名会话'

  return (
    <main className="main">
      <header className="topbar">
        <div className="topbar__title-block">
          <div className="topbar__eyebrow">
            <StatusDot tone={state.connection === undefined ? 'warn' : state.streaming ? 'accent' : 'ok'} pulse={state.streaming} />
            {state.streaming ? 'STREAMING' : 'LIVE'}
            <span className="faint">·</span>
            {state.activeHost?.name ?? '主机'}
          </div>
          <div className="topbar__title">{title}</div>
        </div>
        <div className="topbar__actions">
          <IconButton label="文件" onClick={() => engine.openFiles()}>
            <IconFile size={17} />
          </IconButton>
          <IconButton label="诊断" active={state.inspectorOpen} onClick={() => engine.openInspector(!state.inspectorOpen)}>
            <IconEye size={17} />
          </IconButton>
          <IconButton label="重新同步" onClick={() => void engine.resync()}>
            <IconRefresh size={17} />
          </IconButton>
          <IconButton label="命令面板" onClick={() => engine.openPalette(true)}>
            <IconPalette size={17} />
          </IconButton>
        </div>
      </header>

      <PulseStrip state={state} />

      <div className="chat" ref={scrollRef} onScroll={onScroll}>
        <div className="chat__inner">
          {state.loadingSession && (
            <div className="row" style={{ justifyContent: 'center', padding: 22 }}>
              <Spinner size={18} /><span className="small muted">正在读取会话…</span>
            </div>
          )}
          {!state.loadingSession && items.length === 0 && activeSessionId !== undefined && (
            <EmptyState
              icon={<IconSpark size={22} />}
              title="这段会话还是一张白纸"
              detail="发送第一条指令，Deck 会把主机的流式输出、工具活动和审批请求实时带到这里。"
              action={
                <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'center' }}>
                  {QUICK_PROMPTS.slice(0, 2).map(prompt => (
                    <Button key={prompt} variant="ghost" size="sm" onClick={() => void engine.sendPrompt(prompt)}>{prompt}</Button>
                  ))}
                </div>
              }
            />
          )}
          {activeSessionId === undefined && (
            <EmptyState icon={<IconChat size={22} />} title="选择一段会话" detail="从左侧目录挑选会话，或新建一段会话开始控制远端主机。" />
          )}
          {items.map(item => <ChatRow key={item.id} item={item} />)}
        </div>
      </div>

      {showJump && (
        <div style={{ position: 'relative' }}>
          <button
            type="button"
            className="btn btn--soft btn--sm"
            style={{ position: 'absolute', right: 22, bottom: 12, zIndex: 5, borderRadius: 999 }}
            onClick={() => {
              const element = scrollRef.current
              if (element !== null) element.scrollTop = element.scrollHeight
              stickRef.current = true
              setShowJump(false)
            }}
          >
            <IconArrowDown size={13} /> 回到最新
          </button>
        </div>
      )}

      <Composer engine={engine} state={state} disabled={activeSessionId === undefined} />
    </main>
  )
}

function PulseStrip({ state }: { state: DeckState }) {
  const connection = state.connection
  return (
    <div className="pulse" aria-label="连接状态">
      <span className="pulse__item">
        <span className="pulse__tele"><IconBolt size={11} /></span>
        <span>链路</span><b>{connection?.mode ?? '—'}</b>
      </span>
      <span className="pulse__sep">/</span>
      <span className="pulse__item"><span>RPC</span><b>{connection?.rpcCount ?? 0}</b></span>
      <span className="pulse__sep">/</span>
      <span className="pulse__item"><span>加密</span><b>Noise IK</b></span>
      <span className="pulse__sep">/</span>
      <span className="pulse__item">
        {state.streaming
          ? <><span className="pulse__bars" aria-hidden><i /><i /><i /><i /></span><b>生成中</b></>
          : <><StatusDot tone="ok" /><b>空闲</b></>}
      </span>
      <span className="pulse__sep">/</span>
      <span className="pulse__item"><span>{state.sessions.length}</span><span>会话</span></span>
      <span className="pulse__sep">/</span>
      <span className="pulse__item"><span>{state.workspaces.length}</span><span>工作区</span></span>
      <div className="grow" />
      <span className="pulse__item faint">{state.activeHost?.platform ?? ''}</span>
    </div>
  )
}

function ChatRow({ item }: { item: ChatItem }) {
  if (item.kind === 'message') return <MessageRow item={item} />
  if (item.kind === 'tool') return <ToolRow item={item} />
  if (item.kind === 'approval') return <ApprovalCard item={item} />
  return <QuestionCard item={item} />
}

function MessageRow({ item }: { item: ChatMessage }) {
  const isUser = item.role === 'user'
  return (
    <div className={`msg msg--${isUser ? 'user' : 'assistant'}`}>
      <div className="msg__avatar">
        {isUser ? <span className="mono tiny">U</span> : <IconLogo size={17} />}
      </div>
      <div className="msg__body">
        <div className="msg__bubble">
          {item.reasoning !== undefined && item.reasoning.length > 0 && (
            <details className="reasoning" style={{ marginBottom: item.text.length > 0 ? 10 : 0 }}>
              <summary>推理过程 · {item.reasoning.length} 字</summary>
              <Markdown text={item.reasoning} />
            </details>
          )}
          {item.text.length > 0
            ? <Markdown text={item.text} />
            : item.reasoning === undefined && <span className="muted small">（无正文内容）</span>}
          {item.streaming === true && <span className="streaming-caret" aria-hidden />}
        </div>
        <div className="msg__meta">
          {isUser ? '你' : 'Harness'} · {relativeTime(item.createdAt)}
          {item.streaming === true && <span>· 正在输出</span>}
        </div>
        {item.failed !== undefined && <div className="msg__failed">发送失败：{item.failed}</div>}
      </div>
    </div>
  )
}

function ToolRow({ item }: { item: ChatTool }) {
  return (
    <details className={`tool-card ${item.state === 'running' ? 'tool-card--running' : ''} ${item.state === 'failed' ? 'tool-card--failed' : ''}`}>
      <summary className="tool-card__head">
        <span className="tool-card__icon">{item.state === 'running' ? <Spinner size={13} /> : <IconTool size={14} />}</span>
        <span className="tool-card__name">{item.toolName}</span>
        {item.summary !== undefined && <span className="tool-card__summary">{item.summary}</span>}
        <span className="tool-card__state">{item.state === 'running' ? 'running' : item.state === 'failed' ? 'failed' : 'done'}</span>
      </summary>
      {item.detail !== undefined && <pre className="tool-card__detail">{item.detail}</pre>}
      {item.arguments !== undefined && item.detail === undefined && <pre className="tool-card__detail">{item.arguments}</pre>}
    </details>
  )
}

function ApprovalCard({ item }: { item: ChatApproval }) {
  const engine = useEngine()
  const resolved = item.outcome !== undefined
  return (
    <div className="request-card">
      <div className="request-card__head"><IconTool size={12} /> 需要审批 · {item.toolName}</div>
      {item.reason !== undefined && <div className="request-card__detail">{item.reason}</div>}
      {resolved
        ? (
            <div className="request-card__outcome">
              结果：{item.outcome === 'allowed-once' ? '已允许一次' : item.outcome === 'rejected' ? '已拒绝' : item.outcome === 'cancelled' ? '已被主机取消' : '已失效'}
            </div>
          )
        : (
            <div className="request-card__actions">
              <Button variant="primary" size="sm" onClick={() => void engine.respondApproval(item, 'allowed-once')}>允许一次</Button>
              <Button variant="danger" size="sm" onClick={() => void engine.respondApproval(item, 'rejected')}>拒绝</Button>
            </div>
          )}
    </div>
  )
}

function QuestionCard({ item }: { item: ChatQuestion }) {
  const engine = useEngine()
  const [selected, setSelected] = useState<Record<string, string[]>>({})
  const [custom, setCustom] = useState<Record<string, string>>({})
  const resolved = item.outcome !== undefined
  const submit = () => {
    const answers = item.questions.map(question => ({
      id: question.id,
      selected: selected[question.id] ?? [],
      ...(custom[question.id] !== undefined && custom[question.id]!.trim().length > 0 ? { custom: custom[question.id]!.trim() } : {}),
    }))
    void engine.respondQuestion(item, answers)
  }
  return (
    <div className="request-card">
      <div className="request-card__head"><IconChat size={12} /> 主机提问</div>
      {item.questions.map(question => (
        <div className="col" key={question.id} style={{ gap: 8 }}>
          {question.header !== undefined && <div className="mono tiny faint">{question.header}</div>}
          <div className="request-card__title">{question.question}</div>
          {question.options !== undefined && (
            <div className="request-card__options">
              {question.options.map(option => {
                const isOn = (selected[question.id] ?? []).includes(option.id)
                return (
                  <button
                    key={option.id}
                    type="button"
                    className={`option-btn ${isOn ? 'option-btn--selected' : ''}`}
                    disabled={resolved}
                    onClick={() => setSelected(current => {
                      const previous = current[question.id] ?? []
                      const next = question.multiSelect === true
                        ? (previous.includes(option.id) ? previous.filter(id => id !== option.id) : [...previous, option.id])
                        : [option.id]
                      return { ...current, [question.id]: next }
                    })}
                  >
                    {option.label}
                    {option.description !== undefined && <span className="option-btn__desc">{option.description}</span>}
                  </button>
                )
              })}
            </div>
          )}
          <input
            className="input"
            placeholder="或者输入自定义回答…"
            value={custom[question.id] ?? ''}
            disabled={resolved}
            onChange={event => setCustom(current => ({ ...current, [question.id]: event.target.value }))}
          />
        </div>
      ))}
      {resolved
        ? <div className="request-card__outcome">已{item.outcome === 'answered' ? '回答' : item.outcome === 'queued' ? '排队' : '取消'}</div>
        : (
            <div className="request-card__actions">
              <Button variant="primary" size="sm" onClick={submit}>提交回答</Button>
            </div>
          )}
    </div>
  )
}

function Composer({ engine, state, disabled }: { engine: DeckEngine; state: DeckState; disabled: boolean }) {
  const [text, setText] = useState('')
  const [draftSession, setDraftSession] = useState(state.activeSessionId)
  const areaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    // Keep an in-progress draft when the panel re-renders for other sessions.
    if (state.activeSessionId !== draftSession) {
      setDraftSession(state.activeSessionId)
      setText('')
    }
  }, [state.activeSessionId, draftSession])

  useEffect(() => {
    const area = areaRef.current
    if (area === null) return
    area.style.height = 'auto'
    area.style.height = `${Math.min(area.scrollHeight, window.innerHeight * 0.4)}px`
  }, [text])

  const catalog = state.modelCatalog
  const current = catalog?.current
  const options = useMemo(() => (catalog?.groups ?? []).flatMap(group => group.models.map(model => ({
    value: `${group.id}/${model.id}`,
    label: `${group.name} · ${model.name}`,
    provider: group.id,
    model: model.id,
    efforts: model.reasoning?.efforts ?? [],
    defaultEffort: model.reasoning?.defaultEffort,
  }))), [catalog])
  const currentValue = current === undefined ? '' : `${current.provider}/${current.model}`
  const currentOption = options.find(option => option.value === currentValue)
  const effortValue = current?.reasoningEffort ?? currentOption?.defaultEffort ?? ''

  const send = () => {
    const value = text.trim()
    if (value.length === 0 || disabled || state.streaming) return
    setText('')
    void engine.sendPrompt(value)
  }

  const isMobile = typeof window !== 'undefined' && window.matchMedia('(max-width: 720px)').matches

  return (
    <div className="composer-wrap">
      <div className="composer">
        <textarea
          ref={areaRef}
          value={text}
          disabled={disabled}
          placeholder={disabled ? '先选择一段会话…' : '给远端 Harness 下达指令…'}
          rows={1}
          onChange={event => setText(event.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey && (!isMobile || event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              send()
            }
          }}
        />
        <div className="composer__bar">
          {options.length > 0 && (
            <label className="select-chip" title="切换模型">
              <IconChip size={12} />
              <select
                value={currentValue}
                disabled={state.streaming}
                onChange={event => {
                  const option = options.find(candidate => candidate.value === event.target.value)
                  if (option !== undefined) void engine.selectModel(option.provider, option.model, option.efforts[0]?.id)
                }}
              >
                {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
              <IconChevronDown size={11} />
            </label>
          )}
          {currentOption !== undefined && currentOption.efforts.length > 0 && (
            <label className="select-chip" title="推理强度">
              <span className="faint">effort</span>
              <select
                value={effortValue}
                disabled={state.streaming}
                onChange={event => {
                  if (current !== undefined) void engine.selectModel(current.provider, current.model, event.target.value)
                }}
              >
                {currentOption.efforts.map(effort => <option key={effort.id} value={effort.id}>{effort.name}</option>)}
              </select>
            </label>
          )}
          <span className="composer__hint">
            <Kbd>⌘</Kbd><span>+</span><Kbd>↵</Kbd><span>发送</span>
            <span className="faint">·</span>
            <Kbd>⌘</Kbd><Kbd>K</Kbd><span>面板</span>
          </span>
          {state.streaming
            ? (
                <button className="send-btn send-btn--stop" type="button" title="中止当前回合" aria-label="中止当前回合" onClick={() => void engine.cancelRun()}>
                  <IconStop size={15} />
                </button>
              )
            : (
                <button className="send-btn" type="button" title="发送" aria-label="发送" disabled={disabled || text.trim().length === 0} onClick={send}>
                  <IconSend size={16} />
                </button>
              )}
        </div>
      </div>
    </div>
  )
}
