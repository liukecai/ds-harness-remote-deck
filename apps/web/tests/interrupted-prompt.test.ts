import { describe, expect, it } from 'vitest'
import { releasePendingEchoes } from '../src/lib/engine'
import type { ChatItem } from '../src/lib/types'

function user(id: string, text: string, failed?: string): ChatItem {
  return { kind: 'message', id, sessionId: 's1', role: 'user', text, createdAt: 1, ...(failed === undefined ? {} : { failed }) }
}

const assistant: ChatItem = { kind: 'message', id: 'assistant:1', sessionId: 's1', role: 'assistant', text: 'partial', createdAt: 2 }
const other = user('user:other', 'unrelated question')

/**
 * A prompt accepted by a connection that is gone is never replayed on the new
 * one, so its local echo would otherwise linger forever next to an empty reply.
 * The refreshed transcript has to come from Host history instead.
 */
describe('prompt interrupted by a channel replacement', () => {
  it('drops only the echo of the unconfirmed prompt', () => {
    const items = [user('local:1', 'hello'), assistant, other, user('local:2', 'cancelled before the drop', 'boom')]
    const merged = releasePendingEchoes(items, [{ sessionId: 's1', text: 'hello' }], 's1')
    expect(merged.map(item => item.id)).toEqual(['assistant:1', 'user:other', 'local:2'])
  })

  it('keeps a failed prompt visible so the user can see it was not applied', () => {
    const items = [user('local:1', 'hello', '网络错误')]
    expect(releasePendingEchoes(items, [{ sessionId: 's1', text: 'hello' }], 's1')).toHaveLength(1)
  })

  it('never touches another session with the same prompt text', () => {
    const items = [user('local:1', 'hello')]
    const merged = releasePendingEchoes(items, [{ sessionId: 's2', text: 'hello' }], 's1')
    expect(merged).toHaveLength(1)
  })

  it('is a no-op when nothing was pending', () => {
    const items = [user('local:1', 'hello')]
    expect(releasePendingEchoes(items, [], 's1')).toBe(items)
  })
})
