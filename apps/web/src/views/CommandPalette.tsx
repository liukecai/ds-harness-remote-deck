import { useEffect, useMemo, useRef, useState } from 'react'
import { useDeck, useEngine } from '../store'
import { Kbd } from '../ui/primitives'
import { IconChat, IconEye, IconFile, IconHosts, IconPlus, IconSearch, IconSpark } from '../ui/icons'
import { relativeTime } from '../lib/engine'

interface Command {
  id: string
  label: string
  hint?: string
  group: string
  icon: 'session' | 'new' | 'action' | 'theme' | 'host' | 'file'
  run: () => void
}

/** Command palette: session jump + control actions (⌘K / Ctrl+K). */
export function CommandPalette() {
  const state = useDeck()
  const engine = useEngine()
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    if (state.paletteOpen) {
      setQuery('')
      setActive(0)
      setTimeout(() => inputRef.current?.focus(), 40)
    }
  }, [state.paletteOpen])

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = []
    for (const session of state.sessions) {
      const title = session.title ?? session.cwd?.split('/').filter(Boolean).slice(-1)[0] ?? `会话 ${session.sessionId.slice(0, 8)}`
      list.push({
        id: `session:${session.sessionId}`,
        label: title,
        hint: `${session.running ? '运行中 · ' : ''}${relativeTime(session.updatedAt)}`,
        group: '会话',
        icon: 'session',
        run: () => { void engine.openSession(session.sessionId); engine.openExplorer(false); engine.setMobileTab('chat') },
      })
    }
    for (const workspace of state.workspaces) {
      list.push({
        id: `new:${workspace.workspaceId}`,
        label: `在「${workspace.title || workspace.path}」新建会话`,
        group: '动作',
        icon: 'new',
        run: () => { void engine.newSession(workspace.workspaceId) },
      })
    }
    list.push(
      { id: 'resync', label: '重新同步目录与会话', group: '动作', icon: 'action', run: () => { void engine.resync() } },
      { id: 'hosts', label: '刷新主机列表', group: '动作', icon: 'host', run: () => { void engine.refreshHosts() } },
      { id: 'inspector', label: '打开连接诊断', group: '动作', icon: 'action', run: () => engine.openInspector(true) },
      { id: 'files', label: '浏览工作区文件', group: '动作', icon: 'file', run: () => engine.openFiles(true) },
      { id: 'settings', label: '打开设置', group: '动作', icon: 'action', run: () => engine.openSettings(true) },
      { id: 'theme', label: state.theme === 'dark' ? '切换到浅色主题' : '切换到深色主题', group: '主题', icon: 'theme', run: () => engine.toggleTheme() },
      { id: 'disconnect', label: '断开当前主机', group: '危险', icon: 'action', run: () => { void engine.disconnect() } },
    )
    return list
  }, [engine, state.sessions, state.workspaces, state.theme])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    return needle === '' ? commands : commands.filter(command => command.label.toLowerCase().includes(needle) || command.group.toLowerCase().includes(needle))
  }, [commands, query])

  useEffect(() => { setActive(0) }, [query, state.paletteOpen])

  if (!state.paletteOpen) return null

  const grouped = new Map<string, Command[]>()
  for (const command of filtered) {
    const list = grouped.get(command.group) ?? []
    list.push(command)
    grouped.set(command.group, list)
  }
  const flat = [...grouped.values()].flat()

  const run = (command: Command | undefined) => {
    if (command === undefined) return
    engine.openPalette(false)
    command.run()
  }

  return (
    <div className="palette" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) engine.openPalette(false) }}>
      <div className="palette__panel" role="dialog" aria-modal="true" aria-label="命令面板">
        <div className="palette__input-row">
          <IconSearch size={17} />
          <input
            ref={inputRef}
            className="palette__input"
            placeholder="搜索会话或执行动作…"
            value={query}
            onChange={event => setQuery(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'ArrowDown') { event.preventDefault(); setActive(index => Math.min(flat.length - 1, index + 1)) }
              if (event.key === 'ArrowUp') { event.preventDefault(); setActive(index => Math.max(0, index - 1)) }
              if (event.key === 'Enter') { event.preventDefault(); run(flat[active]) }
            }}
          />
          <Kbd>esc</Kbd>
        </div>
        <div className="palette__list">
          {flat.length === 0 && <div className="palette__empty">没有匹配的命令</div>}
          {[...grouped.entries()].map(([group, items]) => (
            <div key={group}>
              <div className="palette__section">{group}</div>
              {items.map(command => {
                const index = flat.indexOf(command)
                return (
                  <button
                    key={command.id}
                    type="button"
                    className={`palette__item ${index === active ? 'palette__item--active' : ''}`}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => run(command)}
                  >
                    {iconFor(command.icon)}
                    <span className="truncate">{command.label}</span>
                    {command.hint !== undefined && <span className="palette__item-sub">{command.hint}</span>}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function iconFor(kind: Command['icon']) {
  if (kind === 'session') return <IconChat size={15} />
  if (kind === 'new') return <IconPlus size={15} />
  if (kind === 'theme') return <IconSpark size={15} />
  if (kind === 'host') return <IconHosts size={15} />
  if (kind === 'file') return <IconFile size={15} />
  return <IconEye size={15} />
}

