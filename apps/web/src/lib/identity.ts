import { generateKeyPair } from '@dsh-remote/crypto'
import type { DeckDevice, DeckSession } from './types'

const DEVICE_KEY = 'deck.device.v1'
const HOST_KEY = 'deck.lastHost.v1'
const THEME_KEY = 'deck.theme.v1'
const SESSION_KEY = 'deck.session.v1'

/** Device identity material lives in localStorage because it is the browser's
 * only durable client credential. It is the same class of secret a phone keeps
 * in secure storage, so deployments should terminate TLS (Tailscale Funnel,
 * Caddy, nginx) and should not host Deck on an untrusted origin. */
export function loadDevice(): DeckDevice | undefined {
  try {
    const raw = localStorage.getItem(DEVICE_KEY)
    if (raw === null) return undefined
    const parsed = JSON.parse(raw) as DeckDevice
    if (typeof parsed.deviceId !== 'string' || typeof parsed.privateKey !== 'string'
      || typeof parsed.identityKey !== 'string' || typeof parsed.accessToken !== 'string'
      || typeof parsed.refreshToken !== 'string') return undefined
    return parsed
  } catch {
    return undefined
  }
}

export function saveDevice(device: DeckDevice): void {
  localStorage.setItem(DEVICE_KEY, JSON.stringify(device))
}

export function clearDevice(): void {
  localStorage.removeItem(DEVICE_KEY)
}

export function createDeviceIdentity(name: string): {
  deviceId: string
  name: string
  platform: string
  identityKey: string
  privateKey: string
} {
  const pair = generateKeyPair()
  const deviceId = typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : fallbackUuid()
  return {
    deviceId,
    name,
    platform: 'browser',
    identityKey: pair.publicKey,
    privateKey: pair.privateKey,
  }
}

export function loadSession(): DeckSession | undefined {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY)
    if (raw === null) return undefined
    return JSON.parse(raw) as DeckSession
  } catch {
    return undefined
  }
}

export function saveSession(session: DeckSession): void {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
}

export function clearSession(): void {
  sessionStorage.removeItem(SESSION_KEY)
}

export function loadTheme(): 'dark' | 'light' {
  const value = localStorage.getItem(THEME_KEY)
  if (value === 'light' || value === 'dark') return value
  return window.matchMedia?.('(prefers-color-scheme: light)').matches === true ? 'light' : 'dark'
}

export function saveTheme(theme: 'dark' | 'light'): void {
  localStorage.setItem(THEME_KEY, theme)
}

export function loadLastHost(): string | undefined {
  return localStorage.getItem(HOST_KEY) ?? undefined
}

export function saveLastHost(hostId: string): void {
  localStorage.setItem(HOST_KEY, hostId)
}

export function clearLastHost(): void {
  localStorage.removeItem(HOST_KEY)
}

export function suggestDeviceName(): string {
  const ua = navigator.userAgent
  const browser = /Edg\//.test(ua) ? 'Edge' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /Firefox\//.test(ua) ? 'Firefox' : 'Browser'
  const platform = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : 'Linux'
  return `Deck · ${browser} on ${platform}`
}

function fallbackUuid(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  bytes[6] = (bytes[6]! & 0x0f) | 0x40
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
