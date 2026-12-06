import type { HostDetail, HostSummary } from './types'

export const CLIENT_VERSION = '0.1.0'
const API_BASE = '/api/v1'

/** How a failed refresh should be recovered without discarding the device identity. */
export type DeviceRecovery = 'reregister' | 'new-identity' | 'fail'

export function classifyDeviceRecovery(error: unknown): DeviceRecovery {
  if (!(error instanceof ApiError)) return 'fail'
  // Access/refresh credentials expired or rotated: the account token is fresh,
  // so re-register the *same* deviceId + identityKey and keep the key.
  if (error.code === 'AUTH_INVALID' || error.code === 'TOKEN_EXPIRED') return 'reregister'
  // The device itself is gone/revoked or its server-side key changed: only a
  // new identity can register again.
  if (error.code === 'DEVICE_REVOKED' || error.code === 'DEVICE_NOT_FOUND'
    || error.code === 'PEER_IDENTITY_MISMATCH' || error.code === 'AUTH_REQUIRED') return 'new-identity'
  return 'fail'
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly retryable = false,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

const ERROR_TEXT: Record<string, string> = {
  AUTH_INVALID: '账号或密码不正确',
  ACCOUNT_AUTH_REQUIRED: '登录状态已过期，请重新登录',
  AUTH_REQUIRED: '缺少设备凭据',
  RATE_LIMITED: '请求过于频繁，请稍后再试',
  DEVICE_NOT_FOUND: '设备不存在，可能已被撤销',
  DEVICE_REVOKED: '设备已被撤销，请重新登录',
  MEMBERSHIP_REQUIRED: '当前设备没有访问该主机的授权',
  CONNECTION_NOT_FOUND: '连接不存在或已失效',
  INVALID_MESSAGE: '请求格式不正确',
  INTERNAL_ERROR: '服务端内部错误',
  METHOD_NOT_FOUND: '服务端不支持该接口',
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'DELETE' | 'PATCH'
  body?: unknown
  token?: string
  signal?: AbortSignal
  timeoutMs?: number
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), options.timeoutMs ?? 15_000)
  const onExternalAbort = () => controller.abort()
  options.signal?.addEventListener('abort', onExternalAbort, { once: true })
  try {
    let response: Response
    try {
      response = await fetch(`${API_BASE}${path}`, {
        method: options.method ?? (options.body === undefined ? 'GET' : 'POST'),
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...(options.token === undefined ? {} : { Authorization: `Bearer ${options.token}` }),
        },
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
        signal: controller.signal,
      })
    } catch (error) {
      const aborted = controller.signal.aborted && options.signal?.aborted !== true
      throw new ApiError(aborted ? '请求超时，请检查网络' : '无法连接服务端，请检查地址与网络', 'NETWORK', 0, true)
    }
    let data: unknown
    try {
      data = await response.json()
    } catch {
      throw new ApiError(`服务端返回了无法解析的响应（HTTP ${response.status}）`, 'INVALID_RESPONSE', response.status)
    }
    if (!response.ok) {
      const envelope = data as { error?: { code?: unknown; message?: unknown; retryable?: unknown } }
      const code = typeof envelope.error?.code === 'string' ? envelope.error.code : 'INTERNAL_ERROR'
      const message = ERROR_TEXT[code]
        ?? (typeof envelope.error?.message === 'string' ? envelope.error.message : `请求失败（HTTP ${response.status}）`)
      throw new ApiError(message, code, response.status, envelope.error?.retryable === true)
    }
    return data as T
  } finally {
    clearTimeout(timeout)
    options.signal?.removeEventListener('abort', onExternalAbort)
  }
}

export interface LoginResult {
  account: string
  profile?: { displayName?: string }
  isAdmin?: boolean
  token: string
  expiresAt: number
}

export function login(email: string, password: string): Promise<LoginResult> {
  return request<LoginResult>('/auth/login', { body: { email, password } })
}

export interface TokenPair {
  accessToken: string
  accessTokenExpiresAt: number
  refreshToken: string
  refreshTokenExpiresAt: number
}

/** Register this browser as a client device. Only the public half of the
 * identity may ever leave the browser: build the descriptor field by field so a
 * richer local identity object can never leak its private key to the wire. */
export function registerClientDevice(webToken: string, device: {
  deviceId: string
  name: string
  platform: string
  identityKey: string
}): Promise<TokenPair> {
  return request<TokenPair>('/devices/register', {
    token: webToken,
    body: {
      v: 1,
      device: {
        deviceId: device.deviceId,
        name: device.name,
        role: 'client',
        platform: device.platform,
        identityKey: device.identityKey,
        clientVersion: CLIENT_VERSION,
      },
    },
  })
}

export function refreshDevice(deviceId: string, refreshToken: string): Promise<TokenPair> {
  return request<TokenPair>('/auth/refresh', { body: { deviceId, refreshToken } })
}

export async function listHosts(accessToken: string): Promise<HostSummary[]> {
  const result = await request<{ items?: HostSummary[] }>('/devices', { token: accessToken })
  return Array.isArray(result.items) ? result.items.filter(item => item.role === 'host') : []
}

export function hostDetail(accessToken: string, hostId: string): Promise<HostDetail> {
  return request<HostDetail>(`/devices/${encodeURIComponent(hostId)}`, { token: accessToken })
}

export function hostPresence(accessToken: string, hostId: string): Promise<{ online: boolean; lastSeenAt?: number }> {
  return request(`/devices/${encodeURIComponent(hostId)}/presence`, { token: accessToken })
}

export function revokeSelf(accessToken: string): Promise<{ status: string }> {
  return request('/devices/self', { method: 'DELETE', token: accessToken })
}

export function websocketUrl(): string {
  const protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${location.host}/ws/v1/connect`
}

