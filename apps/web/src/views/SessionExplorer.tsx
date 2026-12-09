import { useMemo, useState } from 'react'
import { useDeck, useEngine } from '../store'
import { Button, Chip, IconButton, Spinner, StatusDot } from '../ui/primitives'
import { IconChat, IconChevron, IconPin, IconPlus, IconRefresh, IconSearch, IconSessions, IconX } from '../ui/icons'
import { relativeTime } from '../lib/engine'
import type { RemoteSession, WorkspaceView } from '../lib/types'

interface Group {
  key: string
  title: string
  workspaceId?: string
  sessions: RemoteSession[]
}

/** Session explorer: pinned rail, workspace groups and quick search. */
export function SessionExplorer({ onPick }: { onPick?: () => void }) {
  const engine = useEngine()
  const state = useDeck()
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  const groups = useMemo(() => buildGroups(state.workspaces, state.sessions), [state.workspaces, state.sessions])
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (needle === '') return groups
    return groups
      .map(group => ({
        ...group,
        sessions: group.sessions.filter(session => sessionLabel(session).toLowerCase().includes(needle)
          || (session.cwd ?? '').toLowerCase().includes(needle)),
      }))
      .filter(group => group.sessions.length > 0)
  }, [groups, query])

  const pinned = useMemo(() => state.sessions.filter(session => state.pinnedSessionIds.includes(session.sessionId)), [state.sessions, state.pinnedSessionIds])
  const activeHost = state.activeHost

  return (
    <aside className={`explorer ${state.explorerOpen ? 'explorer--open' : ''}`} aria-label="会话目录">
      <div className="explorer__head">
        <div className="explorer__title-row">
          <span className="explorer__title">Session Explorer</span>
          <div className="row" style={{ gap: 4 }}>
            <IconButton label="刷新目录" onClick={() => void engine.resync()}><IconRefresh size={15} /></IconButton>
            {/* On phones the explorer replaces the transcript; keep a direct way
                back to the conversation without opening a (possibly blank) session. */}
            <IconButton
              label="返回对话"
              className="explorer__close"
              onClick={() => { engine.openExplorer(false); engine.setMobileTab('chat') }}
            >
              <IconX size={17} />
            </IconButton>
          </div>
        </div>
        <div className="explorer__host">
          <StatusDot tone={state.connection === undefined ? 'warn' : 'ok'} pulse={state.connection !== undefined} />
          <span className="truncate">{activeHost?.name ?? '未连接主机'}</span>
          <span className="chip chip--accent" style={{ marginLeft: 'auto' }}>{state.sessions.length} 会话</span>
        </div>
        <div className="search">
          <IconSearch size={14} />
          <input className="input" placeholder="搜索会话或目录" value={query} onChange={event => setQuery(event.target.value)} />
        </div>
      </div>

      <div className="explorer__scroll">
        {pinned.length > 0 && (
          <div className="ws-group">
            <div className="section-label">置顶</div>
            {pinned.map(session => (
              <SessionRow
                key={session.sessionId}
                session={session}
                active={session.sessionId === state.activeSessionId}
                pinned
                onOpen={() => { void engine.openSession(session.sessionId); onPick?.() }}
                onPin={() => void engine.togglePin(session.sessionId)}
              />
            ))}
          </div>
        )}

        {filtered.length === 0 && state.sessions.length === 0 && (
          <div className="col" style={{ padding: '18px 8px', alignItems: 'center', gap: 10 }}>
            <IconSessions size={22} />
            <div className="small muted">这台主机还没有会话</div>
          </div>
        )}

        {filtered.map(group => {
          const isCollapsed = query.trim() === '' && collapsed[group.key] === true
          return (
            <div className="ws-group" key={group.key}>
              <button
                type="button"
                className="ws-group__head"
                onClick={() => setCollapsed(current => ({ ...current, [group.key]: !isCollapsed }))}
              >
                <span className={`ws-group__chev ${isCollapsed ? '' : 'ws-group__chev--open'}`}><IconChevron size={12} /></span>
                <span className="ws-group__name" title={group.title}>{group.title}</span>
                <span className="ws-group__count">{group.sessions.length}</span>
                {group.workspaceId !== undefined && (
                  <span
                    role="button"
                    tabIndex={0}
                    className="icon-btn"
                    title="在此工作区新建会话"
                    onClick={event => {
                      event.stopPropagation()
                      void engine.newSession(group.workspaceId!)
                    }}
                    onKeyDown={event => {
                      if (event.key === 'Enter') {
                        event.stopPropagation()
                        void engine.newSession(group.workspaceId!)
                      }
                    }}
                  >
                    <IconPlus size={13} />
                  </span>
                )}
              </button>
              {!isCollapsed && group.sessions.map(session => (
                <SessionRow
                  key={session.sessionId}
                  session={session}
                  active={session.sessionId === state.activeSessionId}
                  pinned={state.pinnedSessionIds.includes(session.sessionId)}
                  onOpen={() => { void engine.openSession(session.sessionId); onPick?.() }}
                  onPin={() => void engine.togglePin(session.sessionId)}
                />
              ))}
            </div>
          )
        })}
      </div>

      <div className="explorer__foot">
        <div className="conn-mini">
          <IconLinkMini />
          <span>{state.connection === undefined ? '连接中…' : <><b>{state.connection.mode}</b> · {state.connection.rpcCount} rpc</>}</span>
        </div>
        <div className="conn-mini">
          <IconShieldMini />
          <span>端到端加密 · {state.connection?.negotiatedCapabilities.length ?? 0} 项能力</span>
        </div>
        <Button variant="soft" size="sm" icon={<IconPlus size={13} />} className="btn--block" disabled={state.workspaces.length === 0} onClick={() => {
          const workspace = state.workspaces[0]
          if (workspace !== undefined) void engine.newSession(workspace.workspaceId)
        }}>新建会话</Button>
        <Button
          variant="ghost"
          size="sm"
          className="explorer__back"
          icon={<IconChat size={13} />}
          onClick={() => { engine.openExplorer(false); engine.setMobileTab('chat') }}
        >返回对话</Button>
      </div>
    </aside>
  )
}

function SessionRow({ session, active, pinned, onOpen, onPin }: {
  session: RemoteSession
  active: boolean
  pinned: boolean
  onOpen: () => void
  onPin: () => void
}) {
  const label = sessionLabel(session)
  return (
    <div className={`session-row ${active ? 'session-row--active' : ''}`} role="button" tabIndex={0}
      onClick={onOpen}
      onKeyDown={event => { if (event.key === 'Enter') onOpen() }}
    >
      {session.running ? <Spinner size={12} label="运行中" /> : <StatusDot tone={active ? 'accent' : 'idle'} />}
      <span className="session-row__main">
        <span className="session-row__title">{label}</span>
        <span className="session-row__meta">
          {session.origin === 'subagent' ? '子代理' : session.origin === 'side' ? '旁路' : session.agentPreset ?? 'harness'}
          <span>·</span>
          {relativeTime(session.updatedAt)}
          {session.blank && <><span>·</span>空白</>}
        </span>
      </span>
      <button
        type="button"
        className={`icon-btn session-row__pin ${pinned ? 'session-row__pin--on' : ''}`}
        title={pinned ? '取消置顶' : '置顶'}
        aria-label={pinned ? '取消置顶' : '置顶'}
        onClick={event => { event.stopPropagation(); onPin() }}
      >
        <IconPin size={13} />
      </button>
    </div>
  )
}

function sessionLabel(session: RemoteSession): string {
  if (session.title !== undefined && session.title.trim().length > 0) return session.title
  if (session.cwd !== undefined && session.cwd.length > 0) return session.cwd.split('/').filter(Boolean).slice(-1)[0] ?? session.cwd
  return `会话 ${session.sessionId.slice(0, 8)}`
}

export function buildGroups(workspaces: WorkspaceView[], sessions: RemoteSession[]): Group[] {
  const byId = new Map(sessions.map(session => [session.sessionId, session]))
  const seen = new Set<string>()
  const groups: Group[] = []
  for (const workspace of workspaces) {
    const members = workspace.sessionIds.flatMap(id => {
      const session = byId.get(id)
      if (session === undefined) return []
      seen.add(id)
      return [session]
    }).sort((a, b) => b.updatedAt - a.updatedAt)
    if (members.length === 0) continue
    groups.push({
      key: workspace.workspaceId,
      title: workspace.title.length > 0 ? workspace.title : workspace.path.split('/').slice(-1)[0] ?? workspace.path,
      workspaceId: workspace.workspaceId,
      sessions: members,
    })
  }
  const orphans = sessions.filter(session => !seen.has(session.sessionId))
  if (orphans.length > 0) {
    groups.push({
      key: '__loose',
      title: '其他会话',
      sessions: orphans.sort((a, b) => b.updatedAt - a.updatedAt),
    })
  }
  return groups
}

function IconLinkMini() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M10 14a4 4 0 0 0 5.7 0l2.8-2.8a4 4 0 0 0-5.7-5.7L11 7.3" /><path d="M14 10a4 4 0 0 0-5.7 0l-2.8 2.8a4 4 0 0 0 5.7 5.7L13 16.7" /></svg>
}
function IconShieldMini() {
  return <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><path d="M12 3 5 6v5c0 4.4 3 8 7 10 4-2 7-5.6 7-10V6l-7-3Z" /></svg>
}
