/**
 * iOS home-screen (standalone) layout corrections.
 *
 * Two independent iOS behaviours make the top of the page unusable, and both
 * only appear when Deck runs as a home-screen web app:
 *
 * 1. iOS 26 paints a "Liquid Glass" scroll-edge fade behind the status bar that
 *    keeps dimming the page roughly 32px BELOW `env(safe-area-inset-top)`, with
 *    no web opt-out (`theme-color` is ignored). Our topbar lands inside that
 *    band, so its title and buttons look blurred/washed out even though nothing
 *    overlaps them in the DOM. We push the content down by that band only in
 *    standalone mode with a real status bar, so Safari and iOS 26.1 (which
 *    reserves the bar itself and reports inset 0) gain no dead space.
 *
 * 2. WebKit reports `env(safe-area-inset-*)` as 0 for the first frames of a cold
 *    standalone launch (WebKit #191872). Anything that reads the inset at that
 *    moment collapses to the very top of the screen, under the status bar.
 *
 * `@media (display-mode: standalone)` cannot key this off reliably: iOS may not
 * match it even while visually standalone. `navigator.standalone` is the
 * authoritative flag there, so a class is applied from JS instead.
 */

/** Extra offset that clears the iOS 26 scroll-edge fade under the status bar. */
const IOS_SCROLL_EDGE_FADE_PX = 32

type IosNavigator = Navigator & { standalone?: boolean }

export function isIosDevice(): boolean {
  const ua = navigator.userAgent
  return /iPad|iPhone|iPod/u.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

/** True only for an iOS home-screen web app (`navigator.standalone`). */
export function isIosStandalone(): boolean {
  return isIosDevice() && (navigator as IosNavigator).standalone === true
}

/**
 * Reads a safe-area inset through a real box, because `getComputedStyle` on a
 * custom property holding `env()` can return the literal expression rather than
 * a resolved length (WebKit #274773).
 */
function measureInset(edge: 'top' | 'bottom' | 'left' | 'right'): number {
  const probe = document.createElement('div')
  probe.setAttribute('aria-hidden', 'true')
  probe.style.cssText = `position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-${edge}:env(safe-area-inset-${edge},0px)`
  document.documentElement.appendChild(probe)
  const value = parseFloat(getComputedStyle(probe)[`padding${edge[0].toUpperCase()}${edge.slice(1)}` as 'paddingTop'])
  probe.remove()
  return Number.isFinite(value) ? value : 0
}

/**
 * Mirrors the real insets onto `--safe-top` / `--safe-bottom` once iOS has
 * published them. Runs only in iOS standalone, where the cold-start value can
 * start at 0; Safari and desktop keep using the pure CSS `env()` declarations.
 */
function syncMeasuredInsets(): void {
  const style = document.documentElement.style
  const top = measureInset('top')
  const bottom = measureInset('bottom')
  if (top > 0) style.setProperty('--safe-top', `${top}px`)
  if (bottom > 0) style.setProperty('--safe-bottom', `${bottom}px`)
}

/**
 * Applies the iOS standalone corrections. Safe to call more than once: the
 * class is idempotent and the listeners are installed only once.
 */
export function installIosStandaloneInsets(): void {
  if (!isIosStandalone()) return

  const root = document.documentElement
  root.classList.add('is-ios-standalone')

  // Publish the status-bar band the iOS 26 fade covers. Only meaningful when a
  // status bar actually exists; an inset of 0 means iOS reserves it for us.
  const applyFadeOffset = (): void => {
    const top = measureInset('top')
    root.style.setProperty('--ios-status-fade', top > 0 ? `${IOS_SCROLL_EDGE_FADE_PX}px` : '0px')
  }

  applyFadeOffset()
  syncMeasuredInsets()

  // Pin the shell to the height the browser actually shows. In standalone mode
  // neither `100vh` nor `100dvh` is trustworthy across iOS versions and the
  // keyboard, so the exact pixel height wins. Without this the document can end
  // up taller than the screen, and `html { overflow: hidden }` would then clip
  // the bottom nav instead of letting it sit on screen.
  //
  // Opening the keyboard changes BOTH `visualViewport.height` and
  // `visualViewport.offsetTop`: iOS keeps the layout viewport at full height and
  // pans it to reveal the focused field. With the document `overflow: hidden`
  // that pan cannot be undone by scrolling, so the shell would be drawn outside
  // the visible band — which the user sees as a blank screen. While the keyboard
  // is up, the shell therefore adopts the visible height AND is shifted by the
  // offset, so it always covers exactly the part of the screen not hidden by the
  // keyboard.
  const syncViewportHeight = (): void => {
    const viewport = window.visualViewport
    const height = viewport?.height ?? window.innerHeight
    const offsetTop = viewport?.offsetTop ?? 0
    // A height far below the window means the on-screen keyboard is up.
    const keyboardOpen = height > 0 && height < window.innerHeight * 0.75

    if (height > 0) {
      // Keep the resting height so the shell can expand back when the keyboard
      // closes; `100dvh` alone is unreliable in standalone mode.
      if (!keyboardOpen) {
        root.style.setProperty('--app-height', `${Math.round(height)}px`)
        root.style.setProperty('--app-height-visible', `${Math.round(height)}px`)
      } else {
        root.style.setProperty('--app-height-visible', `${Math.round(height)}px`)
      }
    }

    if (keyboardOpen || offsetTop > 0) {
      root.style.setProperty('--app-offset-top', `${Math.round(offsetTop)}px`)
    } else {
      root.style.removeProperty('--app-offset-top')
    }
  }

  // iOS does not always restore the offset once the keyboard closes, which
  // leaves fixed elements misaligned (WebKit #271829). Re-read it after the
  // viewport settles instead of trusting a single resize event.
  const settle = (): void => {
    syncViewportHeight()
    for (const delay of [50, 150, 300, 600]) {
      window.setTimeout(syncViewportHeight, delay)
    }
  }

  // Cold-start frames report 0; re-measure once layout has settled and on the
  // events iOS uses to recompute the viewport (rotation, resume, foreground).
  const remeasure = (): void => {
    applyFadeOffset()
    syncMeasuredInsets()
    syncViewportHeight()
  }
  remeasure()
  requestAnimationFrame(() => requestAnimationFrame(remeasure))
  window.addEventListener('orientationchange', remeasure)
  window.addEventListener('pageshow', remeasure)
  window.addEventListener('resize', settle)
  // `scroll` fires on the visual viewport each time iOS pans it for the
  // keyboard, which is the signal that `offsetTop` moved.
  window.visualViewport?.addEventListener('resize', settle)
  window.visualViewport?.addEventListener('scroll', settle)
  window.addEventListener('focusin', settle)
  window.addEventListener('focusout', settle)
}
