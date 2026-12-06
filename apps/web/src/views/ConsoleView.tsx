import { useState } from 'react'
import { useDeck, useEngine } from '../store'
import { SessionExplorer } from './SessionExplorer'
import { ChatPanel } from './ChatPanel'
import { InspectorPanel } from './InspectorPanel'
import { Button, Chip, Overlay, StatusDot } from '../ui/primitives'
import {
  IconChat, IconHosts, IconLogo, IconRadar, IconRefresh, IconSessions, IconSettings,
} from '../ui/icons'
import { relativeTime } from '../lib/engine'

/** Connected console shell: rail, explorer, transcript, inspector and mobile nav. */
export function ConsoleView() {
  const state = useDeck()
  const engine = useEngine()
  const [hostsOpen, setHostsOpen] = useState(false)

  return (
    <>
      <div className={`deck ${state.inspectorOpen ? 'deck--inspector' : ''}`}>
        <nav className="rail" aria-label="主导航">
          <div className="rail__logo" title="Deck"><IconLogo size={24} /></div>
          <div className="rail__nav">
            <button type="button" className="rail__item" onClick={() => setHostsOpen(true)}>
              <IconHosts size={19} /><span>主机</span>
            </button>
            <button
              type="button"
              className={`rail__item ${state.explorerOpen ? 'rail__item--active' : ''}`}
              onClick={() => { engine.openExplorer(!state.explorerOpen); engine.setMobileTab('session') }}
            >
              <IconSessions size={19} /><span>会话</span>
            </button>
            <button
              type="button"
              className={`rail__item ${!state.explorerOpen && !state.inspectorOpen ? 'rail__item--active' : ''}`}
              onClick={() => { engine.openExplorer(false); engine.setMobileTab('chat') }}
            >
              <IconChat size={19} /><span>对话</span>
            </button>
            <button type="button" className="rail__item" onClick={() => engine.openSettings(true)}>
              <IconSettings size={19} /><span>设置</span>
            </button>
          </div>
          <div className="rail__spacer" />
          <div className="rail__me" title={state.session?.account ?? ''}>{(state.session?.account ?? '?').slice(0, 1).toUpperCase()}</div>
        </nav>

        <SessionExplorer onPick={() => { engine.openExplorer(false); engine.setMobileTab('chat') }} />
        <ChatPanel />
        {state.inspectorOpen && <InspectorPanel />}

        <nav className="bottom-nav mobile-nav" aria-label="移动端导航">
          <button type="button" className={`bottom-nav__item ${state.mobileTab === 'hosts' ? 'bottom-nav__item--active' : ''}`} onClick={() => setHostsOpen(true)}>
            <IconRadar size={19} /><span>主机</span>
          </button>
          <button
            type="button"
            className={`bottom-nav__item ${state.mobileTab === 'session' ? 'bottom-nav__item--active' : ''}`}
            onClick={() => { engine.openExplorer(true); engine.setMobileTab('session') }}
          >
            <IconSessions size={19} /><span>会话</span>
          </button>
          <button
            type="button"
            className={`bottom-nav__item ${state.mobileTab === 'chat' ? 'bottom-nav__item--active' : ''}`}
            onClick={() => { engine.openExplorer(false); engine.setMobileTab('chat') }}
          >
            <IconChat size={19} /><span>对话</span>
          </button>
          <button type="button" className={`bottom-nav__item ${state.mobileTab === 'settings' ? 'bottom-nav__item--active' : ''}`} onClick={() => engine.openSettings(true)}>
            <IconSettings size={19} /><span>设置</span>
          </button>
        </nav>
      </div>

      <Overlay
        open={hostsOpen}
        onClose={() => setHostsOpen(false)}
        title={<span className="row" style={{ gap: 8 }}><IconRadar size={16} /> 切换主机</span>}
      >
        <div className="col" style={{ gap: 10 }}>
          {state.hosts.length === 0 && <div className="muted small">当前账号下还没有主机。</div>}
          {state.hosts.map(host => (
            <div key={host.deviceId} className={`radar-card ${host.deviceId === state.activeHost?.deviceId ? 'radar-card--active' : ''}`} style={{ padding: 13 }}>
              <div className="radar-card__top">
                <div className={`radar-orb ${host.online ? 'radar-orb--online' : 'radar-orb--offline'}`} style={{ width: 32, height: 32 }}><IconRadar size={15} /></div>
                <div className="grow">
                  <div className="radar-card__name" style={{ fontSize: 13.5 }}>{host.name}</div>
                  <div className="radar-card__platform">{host.platform}{host.online ? ` · 在线` : ` · ${relativeTime(host.lastSeenAt)}`}</div>
                </div>
                <StatusDot tone={host.online ? 'ok' : 'idle'} />
              </div>
              <div className="radar-card__foot">
                <Chip tone={host.online ? 'accent' : 'neutral'}>{host.deviceId.slice(0, 10)}…</Chip>
                <Button
                  size="sm"
                  variant={host.deviceId === state.activeHost?.deviceId ? 'secondary' : 'primary'}
                  disabled={!host.online}
                  onClick={() => {
                    setHostsOpen(false)
                    if (host.deviceId !== state.activeHost?.deviceId) void engine.connectHost(host.deviceId)
                  }}
                >
                  {host.deviceId === state.activeHost?.deviceId ? '当前主机' : '连接'}
                </Button>
              </div>
            </div>
          ))}
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <Button variant="ghost" size="sm" icon={<IconRefresh size={13} />} onClick={() => void engine.refreshHosts()}>刷新</Button>
            <Button variant="danger" size="sm" onClick={() => { setHostsOpen(false); void engine.disconnect() }}>断开连接</Button>
          </div>
        </div>
      </Overlay>

    </>
  )
}
