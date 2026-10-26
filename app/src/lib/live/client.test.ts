import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { connectLive, KEEPALIVE_MS, retryDelay, type LiveSocket } from './client'

/**
 * The page's side of a live connection (ADR-091 rule 4): it asks for a ticket,
 * opens the socket on its own host, keeps it alive, hands on what it hears,
 * and after any drop comes back with a growing, jittered wait and re-reads.
 */

const ORG = '11111111-1111-4111-8111-111111111111'
const PAGE = 'https://dashboard.uwumat9.com/overview'
const EVENT = { topic: 'runs', at: '2026-10-26T12:00:00.000Z' }

class FakeSocket implements LiveSocket {
  sent: string[] = []
  closedWith: [number | undefined, string | undefined] | null = null
  onopen: (() => void) | null = null
  onmessage: ((message: { data: unknown }) => void) | null = null
  onclose: (() => void) | null = null
  onerror: (() => void) | null = null
  constructor(readonly url: string) {}
  send(data: string): void {
    this.sent.push(data)
  }
  close(code?: number, reason?: string): void {
    this.closedWith = [code, reason]
    this.onclose?.()
  }
  open(): void {
    this.onopen?.()
  }
  receive(data: unknown): void {
    this.onmessage?.({ data })
  }
  drop(): void {
    this.onclose?.()
  }
}

type Answer = { status: number; body: unknown }
const ticketAnswer = (ticket: string): Answer => ({ status: 200, body: { ticket, path: '/api/live/socket', orgId: ORG } })

function harness(answers: Array<Answer | Error>) {
  const sockets: FakeSocket[] = []
  const asked: string[] = []
  const events = { onEvent: vi.fn(), onReconnect: vi.fn(), onRefused: vi.fn() }
  const live = connectLive(
    {
      pageUrl: PAGE,
      orgId: ORG,
      fetchTicket: async (url) => {
        asked.push(url)
        const next = answers.length > 1 ? answers.shift() : answers[0]
        if (next instanceof Error) throw next
        return next ?? ticketAnswer('t-last')
      },
      openSocket: (url) => {
        const socket = new FakeSocket(url)
        sockets.push(socket)
        return socket
      },
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      random: () => 1,
    },
    events,
  )
  return { live, sockets, asked, events }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('connectLive', () => {
  it("asks for a ticket for its organisation, then opens the socket on the page's own host", async () => {
    const { sockets, asked } = harness([ticketAnswer('t-1')])
    await vi.advanceTimersByTimeAsync(0)

    expect(asked).toEqual([`/api/live/ticket?org=${ORG}`])
    expect(sockets.map((s) => s.url)).toEqual(['wss://dashboard.uwumat9.com/api/live/socket?ticket=t-1'])
  })

  it('hands on every event it understands, and nothing else', async () => {
    const { sockets, events } = harness([ticketAnswer('t-1')])
    await vi.advanceTimersByTimeAsync(0)
    sockets[0]?.open()

    for (const data of ['pong', '{', JSON.stringify({ topic: 'secrets', at: EVENT.at }), JSON.stringify(EVENT)]) sockets[0]?.receive(data)

    expect(events.onEvent.mock.calls).toEqual([[EVENT]])
  })

  it('keeps the socket alive with a ping every 30 seconds while it is open', async () => {
    const { sockets } = harness([ticketAnswer('t-1')])
    await vi.advanceTimersByTimeAsync(0)
    sockets[0]?.open()

    await vi.advanceTimersByTimeAsync(KEEPALIVE_MS * 2)

    expect(sockets[0]?.sent).toEqual(['ping', 'ping'])
  })

  it('comes back after a drop with a growing wait, and asks the page to re-read once it is back', async () => {
    const { sockets, events } = harness([ticketAnswer('t-1')])
    await vi.advanceTimersByTimeAsync(0)
    sockets[0]?.open()
    expect(events.onReconnect).not.toHaveBeenCalled()

    sockets[0]?.drop()
    await vi.advanceTimersByTimeAsync(999)
    expect(sockets).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(sockets).toHaveLength(2)

    sockets[1]?.drop()
    await vi.advanceTimersByTimeAsync(1999)
    expect(sockets).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    sockets[2]?.open()

    expect(events.onReconnect).toHaveBeenCalledTimes(1)
  })

  it('tries again later when no ticket can be had, and re-reads once a late first connection opens', async () => {
    const { sockets, events } = harness([new Error('offline'), { status: 401, body: null }, ticketAnswer('t-3')])
    await vi.advanceTimersByTimeAsync(0)
    expect(sockets).toHaveLength(0)

    await vi.advanceTimersByTimeAsync(1000 + 2000)
    expect(sockets).toHaveLength(1)
    sockets[0]?.open()

    expect(events.onReconnect).toHaveBeenCalledTimes(1)
  })

  it('stops for good when the server says the person is no longer a member', async () => {
    const { sockets, asked, events } = harness([{ status: 403, body: { error: 'forbidden' } }])
    await vi.advanceTimersByTimeAsync(60_000)

    expect(events.onRefused).toHaveBeenCalledTimes(1)
    expect(asked).toHaveLength(1)
    expect(sockets).toHaveLength(0)
  })

  it('ends when the page closes it: the socket is closed and nothing comes back', async () => {
    const { live, sockets, asked } = harness([ticketAnswer('t-1')])
    await vi.advanceTimersByTimeAsync(0)
    sockets[0]?.open()

    live.close()
    await vi.advanceTimersByTimeAsync(120_000)

    expect(sockets[0]?.closedWith?.[0]).toBe(1000)
    expect(sockets[0]?.sent).toEqual([])
    expect(asked).toHaveLength(1)
  })
})

describe('retryDelay', () => {
  it('doubles from one second, stops at thirty, and never waits less than a quarter second', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map((attempt) => retryDelay(attempt, () => 1))).toEqual([
      1000, 2000, 4000, 8000, 16000, 30000, 30000,
    ])
    expect(retryDelay(3, () => 0)).toBe(250)
    expect(retryDelay(3, () => 0.5)).toBe(4000)
  })
})
