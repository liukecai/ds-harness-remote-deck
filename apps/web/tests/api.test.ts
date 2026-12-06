import { afterEach, describe, expect, it, vi } from 'vitest'
import { registerClientDevice } from '../src/lib/api'

describe('device registration payload', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('never sends the private key or unknown fields to the Server', async () => {
    const captured: Array<Record<string, unknown>> = []
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: { body?: string }) => {
      captured.push(JSON.parse(String(init.body)))
      return new Response(JSON.stringify({ accessToken: 'a', refreshToken: 'r', accessTokenExpiresAt: 1, refreshTokenExpiresAt: 2 }), { status: 200, headers: { 'Content-Type': 'application/json' } })
    }))
    const identity = {
      deviceId: '019a0000-0000-7000-8000-000000000001',
      name: 'Deck test',
      platform: 'browser',
      identityKey: 'p'.repeat(43),
      privateKey: 'SECRET-PRIVATE-KEY',
    }
    await registerClientDevice('web-token', identity)
    expect(captured).toHaveLength(1)
    const device = (captured[0] as { device: Record<string, unknown> }).device
    expect(device).toMatchObject({
      deviceId: identity.deviceId,
      name: identity.name,
      role: 'client',
      platform: 'browser',
      identityKey: identity.identityKey,
    })
    expect(JSON.stringify(captured[0])).not.toContain('SECRET-PRIVATE-KEY')
    expect(device).not.toHaveProperty('privateKey')
  })
})

describe('device refresh recovery classification', () => {
  it('keeps the identity for expired credentials but rotates it for revoked devices', async () => {
    const { ApiError, classifyDeviceRecovery } = await import('../src/lib/api')
    expect(classifyDeviceRecovery(new ApiError('x', 'AUTH_INVALID', 401))).toBe('reregister')
    expect(classifyDeviceRecovery(new ApiError('x', 'TOKEN_EXPIRED', 401))).toBe('reregister')
    expect(classifyDeviceRecovery(new ApiError('x', 'DEVICE_REVOKED', 403))).toBe('new-identity')
    expect(classifyDeviceRecovery(new ApiError('x', 'DEVICE_NOT_FOUND', 404))).toBe('new-identity')
    expect(classifyDeviceRecovery(new ApiError('x', 'NETWORK', 0, true))).toBe('fail')
    expect(classifyDeviceRecovery(new Error('boom'))).toBe('fail')
  })
})
