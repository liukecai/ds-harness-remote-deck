import { useEffect } from 'react'
import { useDeck, useEngine } from './store'
import { LoginView } from './views/LoginView'
import { HostsView } from './views/HostsView'
import { ConsoleView } from './views/ConsoleView'
import { CommandPalette } from './views/CommandPalette'
import { FileSheet } from './views/FileSheet'
import { SettingsSheet } from './views/SettingsSheet'
import { PwaBanner } from './views/PwaBanner'
import { Toasts } from './views/Toasts'
import { IconLogo, IconRefresh } from './ui/icons'
import { Mycelium } from './ui/Mycelium'

/** Application shell: boot gate, login, host picker and the connected console. */
export function App() {
  const state = useDeck()
  const engine = useEngine()

  useEffect(() => {
    void engine.boot()
    return () => { void engine.disconnect() }
  }, [engine])

  useEffect(() => {
    // iOS standalone PWAs fire pagehide/pageshow rather than exposing a reliable
    // 'frozen' state, so track both the classic and the Page Lifecycle events.
    const sync = () => engine.setForeground(document.visibilityState === 'visible')
    const onResume = () => engine.setForeground(true)
    const onSuspend = () => engine.setForeground(false)
    document.addEventListener('visibilitychange', sync)
    window.addEventListener('pageshow', onResume)
    window.addEventListener('pagehide', onSuspend)
    return () => {
      document.removeEventListener('visibilitychange', sync)
      window.removeEventListener('pageshow', onResume)
      window.removeEventListener('pagehide', onSuspend)
    }
  }, [engine])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const meta = event.metaKey || event.ctrlKey
      if (meta && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        engine.openPalette(!state.paletteOpen)
        return
      }
      if (event.key === 'Escape') {
        if (state.paletteOpen) engine.openPalette(false)
        else if (state.settingsOpen) engine.openSettings(false)
        else if (state.inspectorOpen) engine.openInspector(false)
        else if (state.explorerOpen) engine.openExplorer(false)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [engine, state.paletteOpen, state.settingsOpen, state.inspectorOpen, state.explorerOpen])

  const connectedView = state.phase === 'connected'

  return (
    <>
      {state.phase === 'boot' && <BootSplash />}
      {state.phase === 'login' && <LoginView />}
      {(state.phase === 'ready' || state.phase === 'error') && <HostsView />}
      {connectedView && <ConsoleView />}
      {state.phase === 'connecting' && (
        <BootSplash label={`正在与 ${state.activeHost?.name ?? '主机'} 建立加密通道…`} />
      )}
      <CommandPalette />
      <FileSheet />
      <SettingsSheet />
      <Toasts />
      <PwaBanner />
    </>
  )
}

function BootSplash({ label = '正在恢复控制台…' }: { label?: string }) {
  const engine = useEngine()
  const state = useDeck()
  return (
    <div className="deck deck--login" style={{ display: 'grid', placeItems: 'center', height: '100%' }}>
      <div className="col" style={{ alignItems: 'center', gap: 18 }}>
        <div className="rail__logo" style={{ width: 62, height: 62, borderRadius: 18 }}>
          <IconLogo size={34} />
        </div>
        <div className="mono tiny faint" style={{ letterSpacing: '0.18em', textTransform: 'uppercase' }}>{label}</div>
        {state.fatalError !== undefined && (
          <div className="col" style={{ alignItems: 'center', gap: 10 }}>
            <div className="chip chip--danger">{state.fatalError}</div>
            <button className="btn btn--soft" onClick={() => engine.boot()} type="button">
              <IconRefresh size={14} /> 重试
            </button>
          </div>
        )}
        <Mycelium />
      </div>
    </div>
  )
}
