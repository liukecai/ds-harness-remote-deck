/*
 * Deck service worker template.
 *
 * `scripts/build-sw.mjs` copies this file to `dist/sw.js` and replaces the two
 * placeholders below with a content-derived version and the exact build output
 * list. Keep this file dependency-free and classic-script compatible: module
 * service workers are still not supported by every browser.
 *
 * Trust boundary: the worker only ever caches the Deck app shell (HTML, JS,
 * CSS, icons, manifest). `/api`, `/ws`, health probes and any non-GET request
 * bypass the worker entirely, so credentials, prompts, tool output and terminal
 * input are never written to Cache Storage.
 */
const VERSION = __DECK_SW_VERSION__
const PRECACHE = __DECK_SW_PRECACHE__

const SCOPE = new URL('./', self.location).href
const SCOPE_PATH = new URL(SCOPE).pathname
const PRECACHE_URLS = PRECACHE.map(path => new URL(path, SCOPE).href)
const INDEX_URL = new URL('./index.html', SCOPE).href
const CACHE_PREFIX = 'deck-'
const PRECACHE_CACHE = `${CACHE_PREFIX}precache-${VERSION}`
const RUNTIME_CACHE = `${CACHE_PREFIX}runtime-${VERSION}`
const NAVIGATION_TIMEOUT_MS = 3500
const RUNTIME_LIMIT = 80

function isControlPlane(pathname) {
  if (pathname === '/api' || pathname.startsWith('/api/')) return true
  if (pathname === '/ws' || pathname.startsWith('/ws/')) return true
  if (pathname === '/health' || pathname === '/healthz' || pathname === '/ready') return true
  // Deck's own health endpoint when the SPA is mounted under a path prefix.
  if (pathname === `${SCOPE_PATH}health`) return true
  return false
}

function offlineResponse() {
  const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#0c1013">
<title>Deck · 离线</title>
<style>
  :root { color-scheme: dark; }
  html, body { height: 100%; margin: 0; }
  body { display: grid; place-items: center; background: #090c0e; color: #e9f4f1;
    font: 14px/1.6 system-ui, -apple-system, "PingFang SC", sans-serif; text-align: center; }
  main { padding: 32px; max-width: 360px; }
  h1 { font-size: 18px; letter-spacing: 0.04em; margin: 0 0 8px; }
  p { margin: 0; color: #7d9491; }
</style>
</head>
<body>
<main>
  <h1>Deck 当前离线</h1>
  <p>应用外壳尚未缓存，或缓存已被清理。请恢复网络后重新打开。</p>
</main>
</body>
</html>`
  return new Response(html, {
    status: 503,
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
  })
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(PRECACHE_CACHE)
    await cache.addAll(PRECACHE_URLS)
  })())
})

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const keys = await caches.keys()
    await Promise.all(
      keys
        .filter(key => key.startsWith(CACHE_PREFIX) && key !== PRECACHE_CACHE && key !== RUNTIME_CACHE)
        .map(key => caches.delete(key)),
    )
    // This worker has already precached its own coherent shell, so it is safe
    // to take control of open clients without a reload.
    await self.clients.claim()
  })())
})

async function handleNavigation(request) {
  const cache = await caches.open(PRECACHE_CACHE)
  const cached = await cache.match(INDEX_URL)
  if (self.navigator.onLine === false) return cached ?? offlineResponse()

  let timer
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve(undefined), NAVIGATION_TIMEOUT_MS)
  })
  const network = fetch(request).catch(() => undefined)
  const winner = await Promise.race([network, timeout])
  clearTimeout(timer)

  if (winner !== undefined && winner.ok) return winner
  if (cached !== undefined) return cached
  return (await network) ?? offlineResponse()
}

async function trimRuntime(cache) {
  const keys = await cache.keys()
  if (keys.length <= RUNTIME_LIMIT) return
  await Promise.all(keys.slice(0, keys.length - RUNTIME_LIMIT).map(key => cache.delete(key)))
}

async function handleAsset(request) {
  // Range requests must reach the network unchanged; caching a 206 would
  // corrupt later full responses.
  if (request.headers.has('range')) return fetch(request)

  const precached = await caches.match(request, { cacheName: PRECACHE_CACHE })
  if (precached !== undefined) return precached

  const runtime = await caches.open(RUNTIME_CACHE)
  const cached = await runtime.match(request)
  if (cached !== undefined) return cached

  try {
    const response = await fetch(request)
    // Only cache successful same-origin responses. Opaque/redirected responses
    // are left untouched so the worker never stores a third-party document.
    if (response.ok && response.type === 'basic') {
      void runtime.put(request, response.clone()).then(() => trimRuntime(runtime)).catch(() => {})
    }
    return response
  } catch {
    const fallback = await caches.match(request)
    return fallback ?? Response.error()
  }
}

self.addEventListener('fetch', event => {
  const request = event.request
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  if (isControlPlane(url.pathname)) return

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request))
    return
  }
  event.respondWith(handleAsset(request))
})

self.addEventListener('message', event => {
  if (event.data !== null && typeof event.data === 'object' && event.data.type === 'SKIP_WAITING') {
    void self.skipWaiting()
  }
})
