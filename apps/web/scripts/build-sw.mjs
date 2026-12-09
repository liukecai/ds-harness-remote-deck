#!/usr/bin/env node
/**
 * Generate `dist/sw.js` after `vite build`.
 *
 * Hashing the complete build output gives every deployment a distinct cache
 * name. The precache list is embedded in the worker, so an installed app can
 * launch its exact matching shell offline while API/WebSocket traffic stays
 * outside Cache Storage.
 */
import { createHash } from 'node:crypto'
import { readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const dist = join(root, 'dist')
const templatePath = join(root, 'pwa', 'service-worker.js')

async function walk(directory, prefix = '') {
  const entries = await readdir(directory, { withFileTypes: true })
  const files = []
  for (const entry of entries) {
    const relative = prefix === '' ? entry.name : `${prefix}/${entry.name}`
    if (entry.isDirectory()) files.push(...await walk(join(directory, entry.name), relative))
    else if (entry.isFile()) files.push(relative)
  }
  return files
}

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

const indexPath = join(dist, 'index.html')
const indexStat = await stat(indexPath).catch(() => undefined)
if (indexStat === undefined || !indexStat.isFile()) {
  throw new Error(`[deck] ${indexPath} is missing; run "vite build" first.`)
}

const files = (await walk(dist))
  .filter(file => file !== 'sw.js')
  .sort()
const ordered = ['index.html', ...files.filter(file => file !== 'index.html')]

const hashes = []
for (const file of ordered) {
  hashes.push(`${file}:${sha256(await readFile(join(dist, file)))}`)
}
const template = await readFile(templatePath, 'utf8')
// Include the worker source itself: a logic-only change must still produce a
// fresh cache namespace instead of reusing the previous precache.
hashes.push(`service-worker:${sha256(Buffer.from(template, 'utf8'))}`)
const version = sha256(hashes.join('\n')).slice(0, 12)

const manifestPath = join(dist, 'manifest.webmanifest')
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
for (const icon of manifest.icons ?? []) {
  const iconPath = String(icon.src ?? '').replace(/^\.\//u, '')
  if (!ordered.includes(iconPath)) {
    throw new Error(`[deck] manifest icon "${icon.src}" is not in the build output.`)
  }
}
if (!ordered.includes('icons/apple-touch-icon.png')) {
  throw new Error('[deck] icons/apple-touch-icon.png is missing; run scripts/generate-pwa-icons.py.')
}

for (const placeholder of ['__DECK_SW_VERSION__', '__DECK_SW_PRECACHE__']) {
  if (!template.includes(placeholder)) {
    throw new Error(`[deck] service worker template is missing ${placeholder}.`)
  }
}
const precache = ordered.map(file => `./${file}`)
const worker = template
  .replace('__DECK_SW_VERSION__', JSON.stringify(version))
  .replace('__DECK_SW_PRECACHE__', JSON.stringify(precache, null, 2))

await writeFile(join(dist, 'sw.js'), worker)

console.log(`[deck] sw.js version ${version}: precaches ${precache.length} files`)
for (const file of precache) {
  const info = await stat(join(dist, file))
  console.log(`[deck]   ${file} (${info.size} bytes)`)
}
