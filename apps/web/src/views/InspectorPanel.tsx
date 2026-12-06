import { useDeck, useEngine } from '../store'
import { Button, Chip, IconButton, SectionLabel } from '../ui/primitives'
import { IconBolt, IconEye, IconLock, IconRefresh, IconX } from '../ui/icons'
import { formatBytes, relativeTime } from '../lib/engine'

/** Connection diagnostics drawer: carrier, identity, capabilities, counters. */
export function InspectorPanel() {
  const state = useDeck()
  const engine = useEngine()
  const connection = state.connection
  const host = state.activeHost
  const mode = connection?.mode ?? '—'
  const path = mode === 'LAN' ? 'lan' : mode === 'P2P' ? 'p2p' : mode === 'TURN' ? 'turn' : mode === 'Relay' ? 'relay' : undefined
  const bytes = (connection?.relayBytesSent ?? 0) + (connection?.relayBytesReceived ?? 0)
  const capabilityCount = connection?.negotiatedCapabilities.length ?? 0

  return (
    <aside className="inspector" aria-label="连接诊断">
      <div className="inspector__head">
        <span className="inspector__title"><IconEye size={13} /> Diagnostics</span>
        <IconButton label="关闭诊断" onClick={() => engine.openInspector(false)}><IconX size={15} /></IconButton>
      </div>

      <section className="col" style={{ gap: 8 }}>
        <SectionLabel>链路</SectionLabel>
        <div className="path-chain">
          {(['lan', 'p2p', 'turn', 'relay'] as const).map(node => (
            <span key={node} className={`path-node ${path === node ? 'path-node--on' : ''}`}>{node.toUpperCase()}</span>
          ))}
        </div>
        <dl className="kv">
          <dt>模式</dt><dd>{mode}</dd>
          <dt>加密</dt><dd>Noise_IK_25519_ChaChaPoly_SHA256</dd>
          <dt>已连接</dt><dd>{connection === undefined ? '—' : relativeTime(connection.connectedAt)}</dd>
          <dt>RPC</dt><dd>{connection?.rpcCount ?? 0}</dd>
          <dt>流量</dt><dd>{bytes === 0 ? '—' : formatBytes(bytes)}</dd>
          <dt>能力</dt><dd>{capabilityCount} 项</dd>
        </dl>
        <div className="meter" aria-hidden><i style={{ width: `${Math.min(100, capabilityCount)}%` }} /></div>
      </section>

      <section className="col" style={{ gap: 8 }}>
        <SectionLabel>主机</SectionLabel>
        <dl className="kv">
          <dt>名称</dt><dd>{host?.name ?? '—'}</dd>
          <dt>平台</dt><dd>{host?.platform ?? '—'}</dd>
          <dt>版本</dt><dd>{host?.clientVersion ?? '—'}</dd>
          <dt>Harness</dt><dd>{host?.harnessVersion ?? '—'}</dd>
          <dt>设备</dt><dd className="mono tiny">{host?.deviceId ?? '—'}</dd>
          <dt>指纹</dt><dd className="mono tiny">{host?.identityKey.slice(0, 16) ?? '—'}…</dd>
        </dl>
        {host !== undefined && (
          <div className="row" style={{ flexWrap: 'wrap' }}>
            <Chip tone={host.online ? 'accent' : 'warn'}>{host.online ? '在线' : '离线'}</Chip>
            <Chip>{host.role}</Chip>
          </div>
        )}
      </section>

      <section className="col" style={{ gap: 8 }}>
        <SectionLabel>当前会话</SectionLabel>
        <dl className="kv">
          <dt>会话</dt><dd className="mono tiny">{state.activeSessionId ?? '—'}</dd>
          <dt>状态</dt><dd>{state.streaming ? '生成中' : '空闲'}</dd>
          <dt>消息</dt><dd>{state.activeSessionId === undefined ? 0 : (state.chats[state.activeSessionId]?.length ?? 0)}</dd>
          <dt>工作区</dt><dd>{state.workspaces.length}</dd>
        </dl>
      </section>

      <section className="col" style={{ gap: 8 }}>
        <SectionLabel>能力清单</SectionLabel>
        <div className="cap-list">
          {(connection?.negotiatedCapabilities ?? []).slice(0, 28).map(capability => <span key={capability} className="cap">{capability}</span>)}
          {capabilityCount === 0 && <span className="faint small">连接建立后显示</span>}
        </div>
      </section>

      <section className="col" style={{ gap: 8 }}>
        <SectionLabel>操作</SectionLabel>
        <Button variant="soft" size="sm" icon={<IconRefresh size={13} />} onClick={() => void engine.resync()}>重新同步</Button>
        <Button variant="secondary" size="sm" icon={<IconBolt size={13} />} onClick={() => void engine.probePresence().then(online => engine.notify({ tone: online === true ? 'success' : 'warn', title: online === true ? '主机在线' : '主机状态未知' }))}>探测在线</Button>
        <Button variant="danger" size="sm" onClick={() => void engine.disconnect()}>断开并返回主机列表</Button>
      </section>

      <div className="row" style={{ gap: 6 }}>
        <IconLock size={12} />
        <span className="mono tiny faint">E2EE · 凭据仅存于本浏览器</span>
      </div>
    </aside>
  )
}
