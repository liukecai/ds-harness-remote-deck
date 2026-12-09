#!/usr/bin/env node
/**
 * Deck edge server.
 *
 * Serves the built SPA from ./dist and reverse-proxies `/api/*` and `/ws/*` to
 * the Remote Server. Deck is deliberately same-origin with the API so browser
 * cookies, WebSocket upgrade and the Server origin check keep working while the
 * console itself stays a static, independently deployable artifact.
 *
 * Environment:
 *   PORT              listen port (default 8787)
 *   HOST              listen host (default 0.0.0.0)
 *   DECK_UPSTREAM_URL Remote Server origin (default http://127.0.0.1:8080)
 *   DECK_BASE         same base the SPA was built with (default "/"); use the
 *                     same value as the build so /deck/sw.js is resolvable
 */
import { createServer, request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { connect as netConnect } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { extname, join, normalize, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('.', import.meta.url))
// Keep the worker's own location in sync with the build so it always runs with
// the registered scope (a nested `new URL('./', location)` resolves one level too deep).
const DEPLOY_BASE = process.env.DECK_BASE ?? '/'
const dist = resolve(root, 'dist')
const indexPath = join(dist, 'index.html')
const port = Number(process.env.PORT ?? 8787)
const host = process.env.HOST ?? '0.0.0.0'
const upstream = new URL(process.env.DECK_UPSTREAM_URL ?? 'http://127.0.0.1:8080')
const upstreamIsTls = upstream.protocol === 'https:'
const upstreamPort = Number(upstream.port || (upstreamIsTls ? 443 : 80))

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

if (!existsSync(indexPath)) {
  console.error(`[deck] dist/index.html is missing. Run "pnpm --filter @dsh-remote/deck build" first.`)
  process.exit(1)
}

/** Rewrite the browser Origin to the upstream origin so the Server origin check passes. */
function upstreamHeaders(headers) {
  const next = { ...headers }
  if (next.origin !== undefined) next.origin = upstream.origin
  delete next['sec-fetch-site']
  delete next['sec-fetch-mode']
  delete next['sec-fetch-dest']
  delete next['x-forwarded-for']
  delete next['x-forwarded-proto']
  next.host = upstream.host
  return next
}

function proxyHttp(req, res) {
  const requestFn = upstreamIsTls ? httpsRequest : httpRequest
  const target = new URL(req.url ?? '/', upstream)
  const proxy = requestFn({
    protocol: upstream.protocol,
    hostname: upstream.hostname,
    port: upstreamPort,
    method: req.method,
    path: target.pathname + target.search,
    headers: upstreamHeaders(req.headers),
  }, upstreamRes => {
    res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers)
    upstreamRes.pipe(res)
  })
  proxy.on('error', error => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ error: { code: 'UPSTREAM_UNAVAILABLE', message: `Cannot reach Remote Server: ${error.message}` } }))
  })
  req.pipe(proxy)
}

function proxyUpgrade(req, socket, head) {
  const headers = upstreamHeaders(req.headers)
  headers.connection = 'Upgrade'
  headers.upgrade = req.headers.upgrade ?? 'websocket'
  const lines = [`GET ${req.url ?? '/ws/v1/connect'} HTTP/1.1`]
  for (const [name, value] of Object.entries(headers)) {
    if (Array.isArray(value)) for (const item of value) lines.push(`${name}: ${item}`)
    else if (value !== undefined) lines.push(`${name}: ${value}`)
  }
  const upstreamSocket = upstreamIsTls
    ? tlsConnect({ host: upstream.hostname, port: upstreamPort, servername: upstream.hostname })
    : netConnect({ host: upstream.hostname, port: upstreamPort })
  const readyEvent = upstreamIsTls ? 'secureConnect' : 'connect'
  const fail = (error) => {
    console.error(`[deck] websocket proxy failed: ${error.message}`)
    socket.destroy()
  }
  upstreamSocket.on('error', fail)
  socket.on('error', () => upstreamSocket.destroy())
  upstreamSocket.once(readyEvent, () => {
    upstreamSocket.removeListener('error', fail)
    upstreamSocket.on('error', () => socket.destroy())
    upstreamSocket.write(`${lines.join('\r\n')}\r\n\r\n`)
    if (head.length > 0) upstreamSocket.write(head)
    socket.setNoDelay(true)
    upstreamSocket.setNoDelay(true)
    upstreamSocket.pipe(socket)
    socket.pipe(upstreamSocket)
  })
}

function fileHeaders(ext, relative = '') {
  // The service worker and manifest must never be pinned by HTTP caching, even
  // though hashed assets next to them are immutable.
  const cacheControl = relative === 'sw.js' || basePathOf(relative) === 'sw.js' || ext === '.html' || ext === '.webmanifest'
    ? 'no-cache'
    : relative.startsWith('icons/')
      ? 'public, max-age=86400'
      : 'public, max-age=31536000, immutable'
  return {
    'Content-Type': MIME[ext] ?? 'application/octet-stream',
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  }
}

function basePathOf(relative) {
  if (!DEPLOY_BASE.startsWith('/') || DEPLOY_BASE === '/') return relative
  const prefix = DEPLOY_BASE.replace(/\/+$/u, '').replace(/^\/+/, '')
  return relative === prefix ? '' : relative.startsWith(`${prefix}/`) ? relative.slice(prefix.length + 1) : relative
}

const server = createServer((req, res) => {
  const path = (req.url ?? '/').split('?')[0] ?? '/'
  if (path.startsWith('/api/') || path === '/health' || path === '/healthz' || path === '/ready') {
    proxyHttp(req, res)
    return
  }
  if (path === '/deck/health') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' })
    res.end(JSON.stringify({ status: 'ok', upstream: upstream.origin }))
    return
  }
  const relative = basePathOf(normalize(decodeURIComponent(path)).replace(/^([/\\])+/, ''))
  const target = resolve(dist, relative)
  const isInside = target === dist || target.startsWith(dist + '/')
  if (relative !== '' && relative !== 'index.html' && isInside && existsSync(target) && statSync(target).isFile()) {
    // Content-Length matters behind tunnels that mishandle chunked responses for
    // large assets; these files are small enough to buffer.
    const body = readFileSync(target)
    res.writeHead(200, { ...fileHeaders(extname(target).toLowerCase(), relative), 'Content-Length': String(body.byteLength) })
    res.end(body)
    return
  }
  // PWA control files must never fall back to index.html: a 200 HTML response
  // for sw.js/manifest would be parsed as the wrong content type.
  if (relative === 'sw.js' || relative === 'manifest.webmanifest') {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-cache' })
    res.end('Not found')
    return
  }
  // SPA fallback.
  const html = readFileSync(indexPath)
  res.writeHead(200, { ...fileHeaders('.html'), 'Content-Length': String(html.byteLength) })
  res.end(html)
})

server.on('upgrade', (req, socket, head) => {
  if ((req.url ?? '').startsWith('/ws/')) {
    proxyUpgrade(req, socket, head)
    return
  }
  socket.destroy()
})

server.listen(port, host, () => {
  console.log(`[deck] console ready on http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`)
  console.log(`[deck] upstream Remote Server: ${upstream.origin}`)
  console.log('[deck] public access: put an HTTPS tunnel/reverse proxy in front of this port')
})
