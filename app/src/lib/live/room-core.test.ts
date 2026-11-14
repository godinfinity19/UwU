import { describe, expect, it, type Mock, vi } from 'vitest'

import type { LiveEvent } from './protocol'
import { broadcast, closeQuietly, type RoomSocket } from './room-core'

/** What a room does with its sockets: tell every open page, and close cleanly. */

const EVENT: LiveEvent = { topic: 'runs', at: '2026-10-26T12:00:00.000Z' }

// the mock is typed by the one function it stands for: since Vitest 4 a bare `vi.fn()` may also be
// constructed, and that type no longer fits a `close(code?, reason?)` slot
function socket(send: (data: string) => void = () => undefined): RoomSocket & { close: Mock<RoomSocket['close']> } {
  return { send, close: vi.fn<RoomSocket['close']>() }
}

describe('broadcast', () => {
  it('sends the same words to every open page and counts them', () => {
    const received: string[] = []
    const sockets = [socket((data) => received.push(data)), socket((data) => received.push(data))]

    expect(broadcast(sockets, EVENT)).toBe(2)
    expect(received).toEqual([JSON.stringify(EVENT), JSON.stringify(EVENT)])
  })

  it('skips a socket closing under it and still reaches the rest', () => {
    const received: string[] = []
    const closing = socket(() => {
      throw new Error('socket closed')
    })

    expect(broadcast([closing, socket((data) => received.push(data))], EVENT)).toBe(1)
    expect(received).toHaveLength(1)
  })
})

describe('closeQuietly', () => {
  it('answers a close with the code the page sent', () => {
    const page = socket()

    closeQuietly(page, 1001, 'going away')

    expect(page.close).toHaveBeenCalledWith(1001, 'going away')
  })

  it('answers with 1000 when the code is one no endpoint may send', () => {
    for (const code of [1004, 1005, 1006, 1015]) {
      const page = socket()

      closeQuietly(page, code, '')

      expect(page.close).toHaveBeenCalledWith(1000, '')
    }
  })

  it('does not throw when the runtime already closed the socket', () => {
    const closed: RoomSocket = {
      send: () => undefined,
      close: () => {
        throw new Error('already closed')
      },
    }

    expect(() => closeQuietly(closed, 1000, '')).not.toThrow()
  })
})
