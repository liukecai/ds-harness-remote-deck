import { pwa, usePwa } from '../lib/pwa'
import { IconRefresh } from '../ui/icons'

/**
 * Small floating status pill for the two states that must not be silent:
 * a waiting app update and an offline launch from the cached shell.
 */
export function PwaBanner() {
  const state = usePwa()

  if (state.updateReady && !state.updateDismissed) {
    return (
      <div className="pwa-banner" role="status" aria-live="polite">
        <span className="pwa-banner__text">控制台有新版本，刷新后生效</span>
        <button className="pwa-banner__action" type="button" onClick={() => pwa.applyUpdate()}>
          <IconRefresh size={12} /> 立即刷新
        </button>
        <button className="pwa-banner__action pwa-banner__action--muted" type="button" onClick={() => pwa.dismissUpdate()}>
          稍后
        </button>
      </div>
    )
  }

  if (state.offline) {
    return (
      <div className="pwa-banner pwa-banner--offline" role="status" aria-live="polite">
        <span className="pwa-banner__text">离线模式 · 本地控制台可用，联网后请重新连接主机</span>
      </div>
    )
  }

  return null
}
