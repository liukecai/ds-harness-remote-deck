import { useSyncExternalStore } from 'react'

/** How the current browser can put Deck on the home screen. */
export type InstallState = 'installed' | 'available' | 'ios-manual' | 'insecure' | 'unsupported'

export interface PwaState {
  /** `beforeinstallprompt` was captured and a native install prompt can run. */
  install: InstallState
  /** A newer service worker finished installing and is waiting to activate. */
  updateReady: boolean
  /** The user postponed the pending update for this session. */
  updateDismissed: boolean
  offline: boolean
  /** A Deck service worker controls this page (app shell is cached). */
  controlled: boolean
  standalone: boolean
  initialized: boolean
}

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

const UPDATE_INTERVAL_MS = 30 * 60 * 1000
const UPDATE_RELOAD_FALLBACK_MS = 4000

const INITIAL_STATE: PwaState = {
  install: 'unsupported',
  updateReady: false,
  updateDismissed: false,
  offline: false,
  controlled: false,
  standalone: false,
  initialized: false,
}

function isIos(): boolean {
  const ua = navigator.userAgent
  return /iPad|iPhone|iPod/u.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

function isStandalone(): boolean {
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true
  return (
    iosStandalone
    || window.matchMedia('(display-mode: standalone)').matches
    || window.matchMedia('(display-mode: fullscreen)').matches
  )
}

function sameState(a: PwaState, b: PwaState): boolean {
  return (
    a.install === b.install
    && a.updateReady === b.updateReady
    && a.updateDismissed === b.updateDismissed
    && a.offline === b.offline
    && a.controlled === b.controlled
    && a.standalone === b.standalone
    && a.initialized === b.initialized
  )
}

/**
 * Browser-side PWA lifecycle: install prompt, service-worker update, offline
 * state. It deliberately owns no secrets and never talks to the Remote Server;
 * the service worker only caches the static app shell.
 */
class PwaManager {
  private state: PwaState = INITIAL_STATE
  private readonly listeners = new Set<() => void>()
  private promptEvent: InstallPromptEvent | undefined
  private registration: ServiceWorkerRegistration | undefined
  private initialized = false
  private reloading = false

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  getState = (): PwaState => this.state

  init(): void {
    if (this.initialized || typeof window === 'undefined') return
    this.initialized = true

    const standalone = isStandalone()
    const install: InstallState = standalone
      ? 'installed'
      : !window.isSecureContext
        ? 'insecure'
        : isIos()
          ? 'ios-manual'
          : 'unsupported'
    this.patch({ initialized: true, standalone, install, offline: !navigator.onLine })

    window.addEventListener('beforeinstallprompt', event => {
      // Keep the browser default suppressed and offer install from Deck's UI.
      event.preventDefault()
      this.promptEvent = event as InstallPromptEvent
      if (this.state.install !== 'installed') this.patch({ install: 'available' })
    })
    window.addEventListener('appinstalled', () => {
      this.promptEvent = undefined
      this.patch({ install: 'installed' })
    })
    window.addEventListener('online', () => { this.patch({ offline: false }) })
    window.addEventListener('offline', () => { this.patch({ offline: true }) })

    const displayMode = window.matchMedia('(display-mode: standalone)')
    const onDisplayModeChange = () => {
      const nowStandalone = isStandalone()
      this.patch({
        standalone: nowStandalone,
        install: nowStandalone ? 'installed' : this.state.install,
      })
    }
    displayMode.addEventListener('change', onDisplayModeChange)

    const start = () => { void this.registerServiceWorker() }
    if (document.readyState === 'complete') start()
    else window.addEventListener('load', start, { once: true })
  }

  /** Run a native install prompt when the browser offered one. */
  async promptInstall(): Promise<'accepted' | 'dismissed' | 'unavailable'> {
    const prompt = this.promptEvent
    if (prompt === undefined) return 'unavailable'
    this.promptEvent = undefined
    await prompt.prompt()
    const choice = await prompt.userChoice
    if (choice.outcome === 'accepted') this.patch({ install: 'installed' })
    else this.patch({ install: isIos() ? 'ios-manual' : 'unsupported' })
    return choice.outcome
  }

  /** Ask the browser for a fresh service worker; resolves true if one is waiting. */
  async checkForUpdate(): Promise<boolean> {
    const registration = this.registration
    if (registration === undefined) return false
    try {
      await registration.update()
      const worker = registration.installing ?? registration.waiting
      if (worker !== null && worker.state !== 'installed' && worker.state !== 'redundant') {
        // `registration.update()` resolves once the fetch starts, not when the
        // new worker finishes caching; give the install a short window so the
        // caller can surface "update ready" instead of a misleading "latest".
        await new Promise<void>(resolve => {
          const timer = window.setTimeout(resolve, 3000)
          worker.addEventListener('statechange', () => {
            if (worker.state === 'installed' || worker.state === 'redundant') {
              window.clearTimeout(timer)
              resolve()
            }
          })
        })
      }
    } catch {
      return false
    }
    if (registration.waiting !== null && navigator.serviceWorker.controller !== null) {
      this.patch({ updateReady: true, updateDismissed: false })
      return true
    }
    return this.state.updateReady
  }

  /** Activate a waiting worker, then reload once it takes control. */
  applyUpdate(): void {
    const waiting = this.registration?.waiting
    if (waiting === null || waiting === undefined) {
      window.location.reload()
      return
    }
    this.reloading = true
    waiting.postMessage({ type: 'SKIP_WAITING' })
    window.setTimeout(() => {
      if (this.reloading) window.location.reload()
    }, UPDATE_RELOAD_FALLBACK_MS)
  }

  dismissUpdate(): void {
    this.patch({ updateDismissed: true })
  }

  private async registerServiceWorker(): Promise<void> {
    if (!import.meta.env.PROD) return
    if (!('serviceWorker' in navigator) || !window.isSecureContext) return
    try {
      const base = import.meta.env.BASE_URL
      const registration = await navigator.serviceWorker.register(`${base}sw.js`, {
        scope: base,
        updateViaCache: 'none',
      })
      this.registration = registration
      this.patch({ controlled: navigator.serviceWorker.controller !== null })

      registration.addEventListener('updatefound', () => {
        const worker = registration.installing
        if (worker === null) return
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller !== null) {
            this.patch({ updateReady: true, updateDismissed: false })
          }
        })
      })
      if (registration.waiting !== null && navigator.serviceWorker.controller !== null) {
        this.patch({ updateReady: true })
      }

      navigator.serviceWorker.addEventListener('controllerchange', () => {
        this.patch({ controlled: true })
        if (this.reloading) window.location.reload()
      })

      window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void registration.update().catch(() => {})
        }
      }, UPDATE_INTERVAL_MS)
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') void this.checkForUpdate()
      })
    } catch {
      // Offline/install support is optional; Deck keeps working online without it.
    }
  }

  private patch(partial: Partial<PwaState>): void {
    const next = { ...this.state, ...partial }
    if (sameState(next, this.state)) return
    this.state = next
    for (const listener of this.listeners) listener()
  }
}

export const pwa = new PwaManager()

/** React binding for the PWA lifecycle state. */
export function usePwa(): PwaState {
  return useSyncExternalStore(pwa.subscribe, pwa.getState, pwa.getState)
}

export function installDescription(state: PwaState): string {
  if (state.install === 'installed') {
    return state.standalone
      ? '已从主屏幕启动；离线时可打开控制台外壳，联网后重新建立加密通道。'
      : '已安装；从主屏幕图标启动可获得独立窗口与离线外壳。'
  }
  if (state.install === 'available') return '浏览器支持一键安装，也可以使用地址栏或菜单中的「安装应用」。'
  if (state.install === 'ios-manual') return '在 Safari 中打开本页 → 分享 → 添加到主屏幕。'
  if (state.install === 'insecure') return '安装与离线缓存需要 HTTPS（localhost 除外）；局域网 HTTP 地址只能在线使用。'
  return '可通过浏览器菜单中的「安装应用 / 添加到主屏幕」手动安装。'
}
