import { describe, expect, it } from 'vitest'

import { LIVE_TICKET_TTL_SECONDS, mintLiveTicket, verifyLiveTicket } from './ticket'

/**
 * The ticket at its boundary: what the dashboard mints, the Worker accepts for
 * a minute, for the organisation and the person it names, and nothing else.
 */

const SECRET = new Uint8Array(32).fill(7)
const OTHER_SECRET = new Uint8Array(32).fill(8)
const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER_ORG = '99999999-9999-4999-8999-999999999999'
const USER = '22222222-2222-4222-8222-222222222222'
const NOW = Date.UTC(2026, 9, 26, 12, 0, 0)

const toBase64Url = (text: string): string =>
  btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const fromBase64Url = (text: string): string => atob(text.replace(/-/g, '+').replace(/_/g, '/'))

describe('live tickets', () => {
  it('open for the organisation and the person they were minted for', async () => {
    const ticket = await mintLiveTicket(SECRET, { orgId: ORG, userId: USER }, NOW)

    await expect(verifyLiveTicket(SECRET, ticket, NOW + 1000)).resolves.toEqual({
      orgId: ORG,
      userId: USER,
      expiresAt: NOW / 1000 + LIVE_TICKET_TTL_SECONDS,
    })
  })

  it('close once their minute is over', async () => {
    const ticket = await mintLiveTicket(SECRET, { orgId: ORG, userId: USER }, NOW)

    await expect(verifyLiveTicket(SECRET, ticket, NOW + LIVE_TICKET_TTL_SECONDS * 1000)).resolves.toBeNull()
  })

  it('refuse one that claims to last longer than a minute from now', async () => {
    const ticket = await mintLiveTicket(SECRET, { orgId: ORG, userId: USER }, NOW)

    await expect(verifyLiveTicket(SECRET, ticket, NOW - 10 * 60 * 1000)).resolves.toBeNull()
  })

  it('refuse one signed with another key', async () => {
    const ticket = await mintLiveTicket(OTHER_SECRET, { orgId: ORG, userId: USER }, NOW)

    await expect(verifyLiveTicket(SECRET, ticket, NOW)).resolves.toBeNull()
  })

  it('refuse one whose organisation was changed after it was signed', async () => {
    const ticket = await mintLiveTicket(SECRET, { orgId: ORG, userId: USER }, NOW)
    const [version, payload, signature] = ticket.split('.')
    const claims: unknown = JSON.parse(fromBase64Url(payload ?? ''))
    const forged = toBase64Url(JSON.stringify({ ...(claims as object), o: OTHER_ORG }))

    await expect(verifyLiveTicket(SECRET, `${version}.${forged}.${signature}`, NOW)).resolves.toBeNull()
  })

  it('refuse anything that is not a ticket', async () => {
    for (const junk of ['', 'v1', 'v1.a', 'v2.a.b', 'v1.a.b.c', 'v1.***.***', 'v1..']) {
      await expect(verifyLiveTicket(SECRET, junk, NOW)).resolves.toBeNull()
    }
  })

  it('name an organisation and a person by their ids only', async () => {
    await expect(mintLiveTicket(SECRET, { orgId: 'acme', userId: USER }, NOW)).rejects.toThrow()
    await expect(mintLiveTicket(SECRET, { orgId: ORG, userId: 'zac@example.com' }, NOW)).rejects.toThrow()
  })
})
