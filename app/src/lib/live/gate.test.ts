import { describe, expect, it } from 'vitest'

import { admitLiveSocket } from './gate'
import { LIVE_SOCKET_PATH } from './protocol'
import { LIVE_TICKET_TTL_SECONDS, mintLiveTicket } from './ticket'

/**
 * The Worker's half of the live gate: a socket reaches a room only as a
 * websocket, from our own page, with a fresh ticket of ours.
 */

const SECRET = new Uint8Array(32).fill(3)
const ORIGIN = 'https://dashboard.uwumat9.com'
const ORG = '11111111-1111-4111-8111-111111111111'
const USER = '22222222-2222-4222-8222-222222222222'
const NOW = Date.UTC(2026, 9, 26, 12, 0, 0)

const options = { secret: SECRET, allowedOrigin: ORIGIN, now: NOW }
const ticket = (): Promise<string> => mintLiveTicket(SECRET, { orgId: ORG, userId: USER }, NOW)

function socketRequest(
  ticketValue: string | null,
  init: { method?: string; headers?: Record<string, string> } = {},
): Request {
  const url = new URL(LIVE_SOCKET_PATH, ORIGIN)
  if (ticketValue !== null) url.searchParams.set('ticket', ticketValue)
  return new Request(url, {
    method: init.method ?? 'GET',
    headers: { upgrade: 'websocket', origin: ORIGIN, ...init.headers },
  })
}

describe('admitLiveSocket', () => {
  it('admits a fresh ticket from our own page, for the organisation and person it names', async () => {
    await expect(admitLiveSocket(socketRequest(await ticket()), options)).resolves.toEqual({
      ok: true,
      orgId: ORG,
      userId: USER,
    })
  })

  it('reads the upgrade header whatever its case', async () => {
    const request = socketRequest(await ticket(), { headers: { upgrade: 'WebSocket' } })

    await expect(admitLiveSocket(request, options)).resolves.toMatchObject({ ok: true })
  })

  it('refuses a request that is not a websocket', async () => {
    const request = socketRequest(await ticket(), { headers: { upgrade: '' } })

    await expect(admitLiveSocket(request, options)).resolves.toMatchObject({ ok: false, status: 426 })
  })

  it('refuses anything but a GET', async () => {
    const request = socketRequest(await ticket(), { method: 'POST' })

    await expect(admitLiveSocket(request, options)).resolves.toMatchObject({ ok: false, status: 405 })
  })

  it("refuses another site's page, even with a valid ticket", async () => {
    const request = socketRequest(await ticket(), { headers: { origin: 'https://evil.example' } })

    await expect(admitLiveSocket(request, options)).resolves.toMatchObject({ ok: false, status: 403 })
  })

  it('refuses a socket without a ticket', async () => {
    await expect(admitLiveSocket(socketRequest(null), options)).resolves.toMatchObject({ ok: false, status: 401 })
  })

  it('refuses a ticket whose minute is over', async () => {
    const later = { ...options, now: NOW + LIVE_TICKET_TTL_SECONDS * 1000 }

    await expect(admitLiveSocket(socketRequest(await ticket()), later)).resolves.toMatchObject({
      ok: false,
      status: 401,
    })
  })
})
