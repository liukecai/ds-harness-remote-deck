import { NoiseIkSession, createNoisePrologue } from '@dsh-remote/crypto'
import type { UpgradeableSecureChannel } from '@dsh-remote/client-core'
import {
  DEFAULT_PREVIOUS_LEG_DRAIN_MS,
  MAX_SECURE_MESSAGE_BYTES,
  SecureMessageCodec,
  SequencedCiphertextReorderBuffer,
  type TransportStats,
} from '@dsh-remote/protocol'
import {
  isSequencedOutboundTransport,
  paceRelayFragments,
  type RemoteTransport,
  type SecureHandshakeTransport,
  type SequencedOutboundTransport,
} from '@dsh-remote/webrtc'

/**
 * Browser port of the product secure channel: Noise IK over the negotiated
 * carrier, typed-message codec, reassembly and ordered-ciphertext buffering.
 * Adapted from the shipped Android/iOS implementation; the only changed
 * dependencies are logging and localized error copy.
 */

export interface SecureIdentity {
  deviceId: string
  privateKey: string
  publicKey: string
}

export interface SecureHost {
  deviceId: string
  identityKey: string
}

interface AttachedLeg {
  readonly leg: SequencedOutboundTransport
  readonly unsubscribeMsg: () => void
  readonly unsubscribeClose: () => void
}

interface DrainingLeg {
  readonly replacedBy: SequencedOutboundTransport
  inboundEndCounter?: number
  outboundDrained: boolean
  readonly timer: ReturnType<typeof setTimeout>
  readonly dispose: () => void
}

type LogFn = (stage: string, data?: Record<string, unknown>) => void

export class SecureTransport implements RemoteTransport, UpgradeableSecureChannel {
  private noise?: NoiseIkSession
  private activeOutbound?: RemoteTransport
  private relayBytesSent = 0
  private relayBytesReceived = 0
  private unsubscribeInner?: () => void
  private unsubscribeInnerClose?: () => void
  private messageCb?: (data: Uint8Array) => void
  private readonly closeHandlers = new Set<(error?: Error) => void>()
  private readonly attachedLegs = new Map<SequencedOutboundTransport, AttachedLeg>()
  private readonly drainingLegs = new Map<RemoteTransport, DrainingLeg>()
  private readonly reorderBuffer: SequencedCiphertextReorderBuffer
  private readonly incoming = new SecureMessageCodec()
  private readonly outgoing = new SecureMessageCodec()
  private closed = false
  private sendTail: Promise<void> = Promise.resolve()
  private queuedSendBytes = 0
  private queuedSends = 0

  constructor(
    private readonly inner: SecureHandshakeTransport,
    private readonly identity: SecureIdentity,
    private readonly host: SecureHost,
    private readonly onHandshakeStarting?: () => void,
    private readonly log: LogFn = () => undefined,
  ) {
    if (host.identityKey.length === 0) throw new Error('目标主机缺少身份公钥，无法建立加密通道。')
    this.reorderBuffer = new SequencedCiphertextReorderBuffer({
      onGapTimeout: () => {
        this.log('secure-receive-failed', { stage: 'reorder-gap-timeout' })
        void this.failAndClose(new Error('加密通道的乱序缓冲超时。'))
      },
    })
  }

  enableLargeSecureMessages(direction: 'incoming' | 'outgoing'): void {
    this[direction].enableLargeMessages()
  }

  get outboundCounter(): number { return this.noise ? Number(this.noise.sendingCounter()) : 0 }

  relayTrafficBytes(): { sent: number; received: number } {
    return { sent: this.relayBytesSent, received: this.relayBytesReceived }
  }

  async connect(): Promise<void> {
    this.closed = false
    this.relayBytesSent = 0
    this.relayBytesReceived = 0
    this.activeOutbound = this.inner
    this.reorderBuffer.clear()
    this.incoming.reset()
    this.outgoing.reset()
    await this.inner.connect()
    const info = this.inner.connectionInfo()
    if (info.localDeviceId !== this.identity.deviceId || info.remoteDeviceId !== this.host.deviceId) {
      await this.inner.close()
      throw new Error('Relay 分配的设备与预期不一致。')
    }
    this.log('handshake', { phase: 'starting' })
    this.onHandshakeStarting?.()
    const noise = new NoiseIkSession({
      role: 'initiator',
      localPrivateKey: this.identity.privateKey,
      localPublicKey: this.identity.publicKey,
      remotePublicKey: this.host.identityKey,
      prologue: createNoisePrologue(info.connectionId, this.host.deviceId, this.identity.deviceId),
    })
    this.noise = noise
    try {
      await waitForResponder(this.inner, noise, this.log)
      this.inner.markSecureReady?.()
      this.log('handshake', { phase: 'ready' })
    } catch (error) {
      noise.destroy()
      this.noise = undefined
      await this.inner.close()
      throw error
    }
    this.unsubscribeInnerClose = this.inner.onClose?.(err => {
      void this.failAndClose(err ?? new Error('加密通道已关闭。'))
    })
  }

  markPreviousLegEndCounter(previousLegEndCounter: number, replacedBy?: SequencedOutboundTransport): void {
    for (const [draining, entry] of this.drainingLegs) {
      if (replacedBy !== undefined && entry.replacedBy !== replacedBy) continue
      entry.inboundEndCounter = previousLegEndCounter
      this.tryDisposeDrainedLeg(draining, entry)
    }
  }

  markPreviousLegOutboundDrained(replacedBy?: SequencedOutboundTransport): void {
    for (const [draining, entry] of this.drainingLegs) {
      if (replacedBy !== undefined && entry.replacedBy !== replacedBy) continue
      entry.outboundDrained = true
      this.tryDisposeDrainedLeg(draining, entry)
    }
  }

  private tryDisposeDrainedLeg(
    draining: RemoteTransport,
    entry: DrainingLeg,
    currentReceiving = this.noise !== undefined ? Number(this.noise.receivingCounter()) : -1,
  ): void {
    if (
      this.noise !== undefined
      && entry.outboundDrained
      && entry.inboundEndCounter !== undefined
      && currentReceiving >= entry.inboundEndCounter
    ) {
      clearTimeout(entry.timer)
      this.drainingLegs.delete(draining)
      entry.dispose()
    }
  }

  attachIncomingLeg(leg: SequencedOutboundTransport): void {
    if (this.closed || this.attachedLegs.has(leg)) return
    const unsubscribeMsg = leg.onSequencedMessage((counter, ciphertext) => {
      this.handleIncomingCiphertext(counter, ciphertext)
    })
    const unsubscribeClose = leg.onClose?.(err => {
      if (this.activeOutbound === leg && !this.closed) {
        void this.failAndClose(err ?? new Error('升级后的 WebRTC 数据通道已关闭。'))
      }
    }) ?? (() => undefined)
    this.attachedLegs.set(leg, { leg, unsubscribeMsg, unsubscribeClose })
  }

  async switchOutboundLeg(
    leg: SequencedOutboundTransport,
    options: { closePrevious?: boolean; drainMs?: number } = {},
  ): Promise<number> {
    const run = this.sendTail.then(async () => {
      if (this.closed) {
        await this.detachLeg(leg)
        return this.outboundCounter
      }
      const prev = this.activeOutbound
      this.activeOutbound = leg
      const endCounter = this.outboundCounter
      if (options.closePrevious && prev !== undefined && prev !== leg) {
        let dispose: (() => void) | undefined
        if (prev === this.inner) {
          const isUpgradedActive = () =>
            !this.closed
            && this.activeOutbound !== undefined
            && this.activeOutbound !== this.inner
            && this.activeOutbound.getStats().connected
          this.inner.markRelayDataSocketDraining?.(isUpgradedActive)
          if (this.inner.retireRelayDataSocket !== undefined) {
            dispose = () => { this.inner.retireRelayDataSocket?.(isUpgradedActive) }
          }
        } else if (isSequencedOutboundTransport(prev)) {
          dispose = () => { void this.detachLeg(prev) }
        }
        if (dispose !== undefined) {
          const existing = this.drainingLegs.get(prev)
          if (existing !== undefined) clearTimeout(existing.timer)
          const drainMs = options.drainMs ?? DEFAULT_PREVIOUS_LEG_DRAIN_MS
          const timer = setTimeout(() => {
            const entry = this.drainingLegs.get(prev)
            if (entry !== undefined) {
              this.drainingLegs.delete(prev)
              entry.dispose()
            }
          }, drainMs)
          ;(timer as { unref?: () => void }).unref?.()
          this.drainingLegs.set(prev, {
            replacedBy: leg,
            inboundEndCounter: undefined,
            outboundDrained: false,
            timer,
            dispose,
          })
        }
      }
      return endCounter
    })
    this.sendTail = run.then(() => undefined, () => undefined)
    return run
  }

  async detachLeg(leg: SequencedOutboundTransport): Promise<void> {
    const draining = this.drainingLegs.get(leg)
    if (draining !== undefined) {
      clearTimeout(draining.timer)
      this.drainingLegs.delete(leg)
    }
    const attached = this.attachedLegs.get(leg)
    if (attached !== undefined) {
      this.attachedLegs.delete(leg)
      attached.unsubscribeMsg()
      attached.unsubscribeClose()
    }
    await leg.close().catch(() => undefined)
  }

  async send(data: Uint8Array): Promise<void> {
    if (data.byteLength > this.outgoing.maxMessageBytes) throw new Error('加密消息超过重组上限。')
    if (this.queuedSends >= 256 || this.queuedSendBytes + data.byteLength > 2 * this.outgoing.maxMessageBytes) {
      throw new Error('加密发送队列超过上限。')
    }
    this.queuedSendBytes += data.byteLength
    this.queuedSends += 1
    const run = this.sendTail.then(() => this.sendNow(data))
    this.sendTail = run.catch(() => undefined)
    try { await run } finally {
      this.queuedSendBytes -= data.byteLength
      this.queuedSends -= 1
    }
  }

  private async sendNow(data: Uint8Array): Promise<void> {
    const frames = this.outgoing.encode(data)
    const paced = data.byteLength > MAX_SECURE_MESSAGE_BYTES
      ? paceRelayFragments(frames, () => (this.activeOutbound ?? this.inner).getStats().mode === 'Relay')
      : frames
    try {
      for await (const plaintext of paced) {
        const noise = this.requireNoise()
        const ciphertext = noise.encrypt(plaintext)
        const counter = Number(noise.sendingCounter() - 1n)
        const target = this.activeOutbound ?? this.inner
        if (isSequencedOutboundTransport(target)) {
          await target.sendSequenced(counter, ciphertext)
        } else {
          this.relayBytesSent += ciphertext.byteLength
          await target.send(ciphertext)
        }
      }
    } catch (error) {
      this.log('secure-send-failed')
      await this.failAndClose(error instanceof Error ? error : new Error('加密发送失败。')).catch(() => undefined)
      throw error
    }
  }

  onMessage(cb: (data: Uint8Array) => void): () => void {
    this.messageCb = cb
    this.unsubscribeInner?.()
    this.unsubscribeInner = this.inner.onSequencedMessage
      ? this.inner.onSequencedMessage((counter, data) => {
          this.relayBytesReceived += data.byteLength
          this.handleIncomingCiphertext(counter, data)
        })
      : this.inner.onMessage(data => {
          this.relayBytesReceived += data.byteLength
          this.handleIncomingCiphertext(undefined, data)
        })
    return () => {
      if (this.messageCb === cb) this.messageCb = undefined
      this.unsubscribeInner?.()
      this.unsubscribeInner = undefined
    }
  }

  private handleIncomingCiphertext(counter: number | undefined, ciphertext: Uint8Array): void {
    const noise = this.noise
    if (noise === undefined || !noise.complete || this.closed) return
    let stage = 'decrypt'
    try {
      if (counter !== undefined) {
        const expected = Number(noise.receivingCounter())
        if (!Number.isSafeInteger(counter) || counter < expected) {
          throw new Error('加密计数器重复或倒序。')
        }
        if (counter > expected) {
          this.reorderBuffer.push(counter, expected, ciphertext)
          return
        }
      }
      this.decryptAndDeliver(noise, ciphertext, s => { stage = s })
      while (!this.closed) {
        const nextExpected = Number(noise.receivingCounter())
        const buffered = this.reorderBuffer.takeNext(nextExpected)
        if (buffered === undefined) break
        stage = 'decrypt'
        this.decryptAndDeliver(noise, buffered, s => { stage = s })
      }
    } catch (error) {
      this.log('secure-receive-failed', { stage, errorName: error instanceof Error ? error.name : 'unknown' })
      void this.failAndClose(error instanceof Error ? error : new Error('加密接收失败。'))
    }
  }

  private decryptAndDeliver(noise: NoiseIkSession, ciphertext: Uint8Array, setStage: (s: string) => void): void {
    const plaintext = noise.decrypt(ciphertext)
    const currentReceiving = Number(noise.receivingCounter())
    this.reorderBuffer.onExpectedAdvanced(currentReceiving)
    for (const [leg, draining] of this.drainingLegs) {
      this.tryDisposeDrainedLeg(leg, draining, currentReceiving)
    }
    setStage('reassembly')
    const message = this.incoming.decode(plaintext)
    if (message !== undefined && this.messageCb !== undefined) {
      setStage('message-handler')
      this.messageCb(message)
    }
  }

  onClose(cb: (error?: Error) => void): () => void {
    this.closeHandlers.add(cb)
    return () => this.closeHandlers.delete(cb)
  }

  private async failAndClose(error?: Error): Promise<void> {
    const wasClosed = this.closed
    await this.close()
    if (!wasClosed) {
      for (const cb of this.closeHandlers) cb(error)
    }
  }

  async close(): Promise<void> {
    if (this.closed) return
    this.closed = true
    this.reorderBuffer.clear()
    this.unsubscribeInner?.()
    this.unsubscribeInner = undefined
    this.unsubscribeInnerClose?.()
    this.unsubscribeInnerClose = undefined
    for (const [, draining] of this.drainingLegs) clearTimeout(draining.timer)
    this.drainingLegs.clear()
    const legs = [...this.attachedLegs.values()]
    this.attachedLegs.clear()
    for (const entry of legs) {
      entry.unsubscribeMsg()
      entry.unsubscribeClose()
      await entry.leg.close().catch(() => undefined)
    }
    this.activeOutbound = undefined
    this.incoming.reset()
    this.outgoing.reset()
    this.noise?.destroy()
    this.noise = undefined
    await this.inner.close()
  }

  getStats(): TransportStats {
    const active = this.activeOutbound
    if (active !== undefined && active !== this.inner) {
      return active.getStats()
    }
    return this.inner.getStats()
  }

  private requireNoise(): NoiseIkSession {
    if (this.noise === undefined || !this.noise.complete || this.closed) {
      throw new Error('加密通道尚未就绪。')
    }
    return this.noise
  }
}

async function waitForResponder(
  inner: SecureHandshakeTransport,
  noise: NoiseIkSession,
  log: LogFn,
): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    let settled = false
    const timer = setTimeout(() => finish(new Error('加密握手超时（10 秒无响应）。')), 10_000)
    const unsubscribe = inner.onHandshake((step, data) => {
      if (settled) return
      try {
        if (step !== 2) throw new Error(`加密握手步骤顺序错误（收到 step ${step}）。`)
        noise.readHandshake(data)
        if (!noise.complete) throw new Error('加密握手未完成。')
        finish()
      } catch (error) {
        finish(error instanceof Error ? error : new Error('加密握手失败。'))
      }
    })
    const unsubscribeClose = inner.onClose?.(error => {
      finish(error ?? new Error('加密握手失败。'))
    })
    const finish = (error?: Error): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      unsubscribe()
      unsubscribeClose?.()
      if (error === undefined) resolve()
      else {
        log('handshake-failed', { message: error.message })
        reject(error)
      }
    }
    void inner.sendHandshake(1, noise.writeHandshake()).catch(error => {
      finish(error instanceof Error ? error : new Error('发送加密握手失败。'))
    })
  })
}
