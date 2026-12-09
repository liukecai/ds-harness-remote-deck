import { useState } from 'react'
import { identityFingerprint } from '@dsh-remote/crypto'
import { useDeck, useEngine } from '../store'
import { Button, Chip, Kbd, Overlay, SectionLabel } from '../ui/primitives'
import { IconBolt, IconDownload, IconLock, IconMoon, IconSun } from '../ui/icons'
import { installDescription, pwa, usePwa } from '../lib/pwa'
import { relativeTime } from '../lib/engine'

/** Preferences, identity material and session actions. */
export function SettingsSheet() {
  const state = useDeck()
  const engine = useEngine()
  const pwaState = usePwa()
  const [confirmForget, setConfirmForget] = useState(false)
  const [installNote, setInstallNote] = useState<string | undefined>(undefined)

  const handleInstall = async () => {
    const outcome = await pwa.promptInstall()
    if (outcome === 'dismissed') setInstallNote('已取消安装；可稍后从浏览器菜单重新安装。')
    else if (outcome === 'unavailable') setInstallNote('浏览器没有提供安装提示，请使用菜单中的「安装应用」。')
    else setInstallNote(undefined)
  }

  const fingerprint = (() => {
    try {
      return state.device === undefined ? '—' : identityFingerprint(state.device.identityKey)
    } catch {
      return '—'
    }
  })()

  return (
    <Overlay open={state.settingsOpen} onClose={() => { engine.openSettings(false); setConfirmForget(false) }} title="控制台设置">
      <section className="col" style={{ gap: 4 }}>
        <SectionLabel>外观</SectionLabel>
        <div className="settings-row">
          <div className="settings-row__main">
            <span className="settings-row__title">主题</span>
            <span className="settings-row__detail">深色适合值守大屏，浅色适合白天移动端。</span>
          </div>
          <div className="segmented" role="group" aria-label="主题">
            <button type="button" aria-pressed={state.theme === 'dark'} onClick={() => { if (state.theme !== 'dark') engine.toggleTheme() }}>
              <IconMoon size={12} /> 深色
            </button>
            <button type="button" aria-pressed={state.theme === 'light'} onClick={() => { if (state.theme !== 'light') engine.toggleTheme() }}>
              <IconSun size={12} /> 浅色
            </button>
          </div>
        </div>
      </section>

      <section className="col" style={{ gap: 4 }}>
        <SectionLabel>应用</SectionLabel>
        <div className="settings-row">
          <div className="settings-row__main">
            <span className="settings-row__title">
              {pwaState.install === 'installed' ? (pwaState.standalone ? '已安装为独立应用' : '已安装到桌面') : '安装到手机桌面'}
            </span>
            <span className="settings-row__detail">{installDescription(pwaState)}</span>
            {installNote !== undefined && <span className="settings-row__detail">{installNote}</span>}
          </div>
          {pwaState.install === 'available'
            ? (
                <Button variant="soft" size="sm" icon={<IconDownload size={14} />} onClick={() => { void handleInstall() }}>
                  安装
                </Button>
              )
            : <Chip tone={pwaState.install === 'installed' ? 'accent' : 'neutral'}>{pwaState.install === 'installed' ? 'PWA' : 'web'}</Chip>}
        </div>
        <div className="settings-row">
          <div className="settings-row__main">
            <span className="settings-row__title">离线外壳与更新</span>
            <span className="settings-row__detail">
              {pwaState.controlled
                ? '应用外壳由 Service Worker 缓存；API、WebSocket、凭据与消息内容从不缓存。'
                : pwaState.install === 'insecure'
                  ? '需要 HTTPS 才能启用 Service Worker、离线启动与安装。'
                  : 'Service Worker 尚未接管当前页面；刷新后启用离线外壳。'}
            </span>
            {pwaState.updateReady && (
              <span className="settings-row__detail" style={{ color: 'var(--accent)' }}>新版本已下载，等待刷新。</span>
            )}
          </div>
          {pwaState.updateReady
            ? <Button variant="soft" size="sm" onClick={() => pwa.applyUpdate()}>立即刷新</Button>
            : <Button variant="ghost" size="sm" disabled={!pwaState.controlled} onClick={() => { void pwa.checkForUpdate() }}>检查更新</Button>}
        </div>
      </section>

      <section className="col" style={{ gap: 4 }}>
        <SectionLabel>账号与部署</SectionLabel>
        <div className="settings-row">
          <div className="settings-row__main">
            <span className="settings-row__title">{state.session?.account ?? '未登录'}</span>
            <span className="settings-row__detail mono">{window.location.origin}</span>
          </div>
          <Chip tone="cool">web</Chip>
        </div>
        <div className="settings-row">
          <div className="settings-row__main">
            <span className="settings-row__title">浏览器设备</span>
            <span className="settings-row__detail mono">{state.device?.name ?? '—'}</span>
            <span className="settings-row__detail mono">{state.device?.deviceId ?? '—'}</span>
          </div>
          <Chip tone="accent">client</Chip>
        </div>
        <div className="settings-row">
          <div className="settings-row__main">
            <span className="settings-row__title">身份指纹</span>
            <span className="settings-row__detail mono">{fingerprint}</span>
          </div>
          <IconLock size={15} />
        </div>
      </section>

      <section className="col" style={{ gap: 4 }}>
        <SectionLabel>当前连接</SectionLabel>
        <div className="settings-row">
          <div className="settings-row__main">
            <span className="settings-row__title">{state.activeHost?.name ?? '未连接主机'}</span>
            <span className="settings-row__detail">
              {state.connection === undefined
                ? '尚未建立加密通道'
                : `${state.connection.mode} · 已连接 ${relativeTime(state.connection.connectedAt)} · ${state.connection.rpcCount} 次 RPC`}
            </span>
          </div>
          {state.connection !== undefined && <Chip tone="accent"><IconBolt size={10} /> E2EE</Chip>}
        </div>
      </section>

      <section className="col" style={{ gap: 4 }}>
        <SectionLabel>快捷键</SectionLabel>
        <div className="settings-row"><div className="settings-row__main"><span className="settings-row__title">命令面板</span></div><Kbd>⌘</Kbd><Kbd>K</Kbd></div>
        <div className="settings-row"><div className="settings-row__main"><span className="settings-row__title">发送消息</span></div><Kbd>⌘</Kbd><span className="faint">+</span><Kbd>↵</Kbd></div>
        <div className="settings-row"><div className="settings-row__main"><span className="settings-row__title">关闭浮层</span></div><Kbd>esc</Kbd></div>
      </section>

      <section className="col" style={{ gap: 8 }}>
        <SectionLabel>操作</SectionLabel>
        <div className="row" style={{ flexWrap: 'wrap' }}>
          <Button variant="soft" size="sm" onClick={() => void engine.resync()} disabled={state.connection === undefined}>重新同步</Button>
          <Button variant="secondary" size="sm" onClick={() => void engine.disconnect()} disabled={state.connection === undefined && state.phase !== 'connected'}>断开连接</Button>
          <Button variant="ghost" size="sm" onClick={() => void engine.logout()}>退出登录</Button>
          {!confirmForget
            ? <Button variant="danger" size="sm" onClick={() => setConfirmForget(true)}>清除设备身份</Button>
            : (
                <span className="row">
                  <span className="small" style={{ color: 'var(--danger)' }}>会撤销这个浏览器设备，确定？</span>
                  <Button variant="danger" size="sm" onClick={() => void engine.forgetDevice()}>确认清除</Button>
                  <Button variant="ghost" size="sm" onClick={() => setConfirmForget(false)}>取消</Button>
                </span>
              )}
        </div>
        <span className="settings-row__detail">
          清除后需要在 Server 上重新登录，并会注册一个新的浏览器设备。浏览器设备私钥只保存在本机 localStorage。
        </span>
      </section>

      <section className="col" style={{ gap: 4 }}>
        <SectionLabel>关于</SectionLabel>
        <div className="settings-row">
          <div className="settings-row__main">
            <span className="settings-row__title">Deck · 远程控制台</span>
            <span className="settings-row__detail">
              原创 Web 控制端，复用 DSH Remote v1 线协议（Noise IK + Relay/WebRTC）。非官方界面，与 Harness 原生 UI 独立。
            </span>
          </div>
          <Chip>v0.1.0</Chip>
        </div>
      </section>
    </Overlay>
  )
}
