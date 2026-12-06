import { useMemo, useState } from 'react'
import { useDeck, useEngine } from '../store'
import { Button, Chip, EmptyState, IconButton, SectionLabel, StatusDot } from '../ui/primitives'
import { IconBolt, IconHosts, IconLogo, IconRadar, IconRefresh, IconSessions, IconSettings, IconSpark } from '../ui/icons'
import { relativeTime } from '../lib/engine'
import type { HostSummary } from '../lib/types'

/** Host picker: the first screen after login. */
export function HostsView() {
  const engine = useEngine()
  const state = useDeck()
  const [busyHost, setBusyHost] = useState<string | undefined>(state.phase === 'connecting' ? state.activeHost?.deviceId : undefined)
  const online = useMemo(() => state.hosts.filter(host => host.online), [state.hosts])
  const offline = useMemo(() => state.hosts.filter(host => !host.online), [state.hosts])

  const connect = async (host: HostSummary) => {
    if (busyHost !== undefined) return
    setBusyHost(host.deviceId)
    try {
      await engine.connectHost(host.deviceId)
    } finally {
      setBusyHost(undefined)
    }
  }

  return (
    <div className={state.phase === 'connected' ? 'deck deck--hosts' : 'deck deck--hosts'}>
      <Rail active="hosts" onHosts={() => engine.openSettings(false)} />
      <main className="main">
        <div className="hosts">
          <div className="hosts__inner">
            <header className="hosts__hero">
              <div>
                <div className="mono tiny faint" style={{ letterSpacing: '0.18em', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 8 }}>
                  <IconRadar size={13} /> 主机雷达 · {state.session?.account ?? ''}
                </div>
                <h1>选择一台主机开始值守</h1>
                <p>设备必须与当前浏览器同属一个 Remote 账号，并已授权为 Host。连接后所有会话都在主机上执行，浏览器只负责控制。</p>
              </div>
              <div className="hosts__hero-actions">
                <Button variant="ghost" size="sm" icon={<IconRefresh size={14} />} onClick={() => void engine.refreshHosts()}>刷新</Button>
                <IconButton label="设置" onClick={() => engine.openSettings(true)}><IconSettings size={17} /></IconButton>
              </div>
            </header>

            <div className="hosts__section-head">
              <h2>在线主机</h2>
              <Chip tone={online.length > 0 ? 'accent' : 'neutral'}>{online.length}</Chip>
              <div className="grow" />
              <span className="mono tiny faint">自动刷新 12s</span>
            </div>

            {online.length === 0 && offline.length === 0 && (
              <EmptyState
                icon={<IconHosts size={22} />}
                title="还没有可用的主机"
                detail={state.phase === 'connecting'
                  ? '正在连接…'
                  : '在目标电脑的 DSH 里安装 ds-harness-remote 插件并授权为 Host，或检查当前账号是否与主机一致。'}
                action={<Button size="sm" variant="soft" icon={<IconRefresh size={14} />} onClick={() => void engine.refreshHosts()}>重新扫描</Button>}
              />
            )}

            {online.length > 0 && (
              <div className="radar-grid">
                {online.map(host => (
                  <HostCard key={host.deviceId} host={host} busy={busyHost === host.deviceId} onConnect={() => void connect(host)} />
                ))}
              </div>
            )}

            {offline.length > 0 && (
              <>
                <SectionLabel aside={`${offline.length} 台离线`}>离线主机</SectionLabel>
                <div className="radar-grid">
                  {offline.map(host => (
                    <HostCard key={host.deviceId} host={host} busy={busyHost === host.deviceId} onConnect={() => void connect(host)} />
                  ))}
                </div>
              </>
            )}

            <div className="row" style={{ marginTop: 10, flexWrap: 'wrap' }}>
              <Chip tone="cool"><IconSpark size={11} /> 浏览器设备</Chip>
              <span className="mono tiny faint truncate">{state.device?.deviceId ?? ''}</span>
              <div className="grow" />
              <Button variant="ghost" size="sm" onClick={() => void engine.logout()}>退出登录</Button>
            </div>
          </div>
        </div>
        <BottomRail active="hosts" onSelect={tab => {
          if (tab === 'settings') engine.openSettings(true)
        }} />
      </main>
    </div>
  )
}

function HostCard({ host, busy, onConnect }: { host: HostSummary; busy: boolean; onConnect: () => void }) {
  return (
    <article className={`radar-card ${host.online ? '' : 'radar-card--offline'}`}>
      <div className="radar-card__top">
        <div className={`radar-orb ${host.online ? 'radar-orb--online' : 'radar-orb--offline'}`}>
          <IconRadar size={18} />
        </div>
        <div className="grow">
          <div className="radar-card__name">{host.name.length > 0 ? host.name : host.deviceId.slice(0, 12)}</div>
          <div className="radar-card__platform">{host.platform}{host.harnessVersion !== undefined ? ` · harness ${host.harnessVersion}` : ''}</div>
        </div>
        <StatusDot tone={host.online ? 'ok' : 'idle'} pulse={host.online} />
      </div>
      <div className="radar-card__meta">
        <Chip tone={host.online ? 'accent' : 'neutral'}>
          {host.online ? '在线' : `离线 · ${relativeTime(host.lastSeenAt)}`}
        </Chip>
        {host.clientVersion !== undefined && <Chip>plugin {host.clientVersion}</Chip>}
        {host.attentionDigest !== undefined && <Chip tone="warn"><IconBolt size={10} /> 有待处理</Chip>}
      </div>
      <div className="radar-card__foot">
        <span className="mono tiny faint truncate" title={host.deviceId}>{host.deviceId.slice(0, 18)}…</span>
        <Button variant={host.online ? 'primary' : 'secondary'} size="sm" disabled={busy || !host.online} onClick={onConnect}>
          {busy ? '连接中…' : host.online ? '连接' : '不可用'}
        </Button>
      </div>
    </article>
  )
}

export function Rail({ active, onHosts }: { active: 'hosts'; onHosts?: () => void }) {
  const engine = useEngine()
  return (
    <nav className="rail" aria-label="主导航">
      <div className="rail__logo" title="Deck"><IconLogo size={24} /></div>
      <div className="rail__nav">
        <button type="button" className={`rail__item ${active === 'hosts' ? 'rail__item--active' : ''}`} onClick={() => onHosts?.()}>
          <IconHosts size={19} /><span>主机</span>
        </button>
        <button type="button" className="rail__item" onClick={() => engine.openSettings(true)}>
          <IconSettings size={19} /><span>设置</span>
        </button>
      </div>
      <div className="rail__spacer" />
      <div className="rail__me" title="账号">{(engine.getState().session?.account ?? '?').slice(0, 1).toUpperCase()}</div>
    </nav>
  )
}

export function BottomRail({ active, onSelect }: { active: 'hosts' | 'session' | 'chat' | 'settings'; onSelect: (tab: 'hosts' | 'session' | 'chat' | 'settings') => void }) {
  const items: Array<{ id: typeof active; label: string }> = [
    { id: 'hosts', label: '主机' },
    { id: 'session', label: '会话' },
    { id: 'chat', label: '对话' },
    { id: 'settings', label: '设置' },
  ]
  return (
    <nav className="bottom-nav mobile-only" style={{ display: undefined }} aria-label="移动端导航">
      {items.map(item => (
        <button
          key={item.id}
          type="button"
          className={`bottom-nav__item ${active === item.id ? 'bottom-nav__item--active' : ''}`}
          onClick={() => onSelect(item.id)}
        >
          {item.id === 'hosts' ? <IconHosts size={19} /> : item.id === 'session' ? <IconSessions size={19} /> : item.id === 'chat' ? <IconSpark size={19} /> : <IconSettings size={19} />}
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  )
}
