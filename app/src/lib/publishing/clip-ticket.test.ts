import { describe, expect, it } from 'vitest'

import { signTicket } from '@/lib/crypto/signed-ticket'
import { mintLiveTicket } from '@/lib/live/ticket'

import { CLIP_TICKET_TTL_SECONDS, mintClipTicket, verifyClipTicket } from './clip-ticket'

const SECRET = new Uint8Array(32).fill(7)
const OTHER_SECRET = new Uint8Array(32).fill(9)
const ORG = '11111111-1111-4111-8111-111111111111'
const PUBLICATION = '42f72757-5cb3-4978-b88b-1c857a97dc8f'
const USER = '22222222-2222-4222-8222-222222222222'
const BYTES = 144_079_417
const NOW = Date.UTC(2026, 11, 18, 3, 0, 0)
const subject = { orgId: ORG, publicationId: PUBLICATION, bytes: BYTES }

describe('a clip ticket', () => {
  it('names the organisation, the publication and the clip’s size for half an hour', async () => {
    const ticket = await mintClipTicket(SECRET, subject, NOW)
    await expect(verifyClipTicket(SECRET, ticket, NOW + 29 * 60 * 1000)).resolves.toEqual({
      orgId: ORG,
      publicationId: PUBLICATION,
      bytes: BYTES,
      expiresAt: Math.floor(NOW / 1000) + CLIP_TICKET_TTL_SECONDS,
    })
  })

  it('ends after its half hour, and is not taken from before it was minted', async () => {
    const ticket = await mintClipTicket(SECRET, subject, NOW)
    await expect(verifyClipTicket(SECRET, ticket, NOW + CLIP_TICKET_TTL_SECONDS * 1000)).resolves.toBeNull()
    await expect(verifyClipTicket(SECRET, ticket, NOW - 10 * 60 * 1000)).resolves.toBeNull()
  })

  it('is refused under another key, and with claims its signature was not made for', async () => {
    const ticket = await mintClipTicket(OTHER_SECRET, subject, NOW)
    await expect(verifyClipTicket(SECRET, ticket, NOW)).resolves.toBeNull()
    const [version, , signature] = (await mintClipTicket(SECRET, subject, NOW)).split('.')
    const other = await mintClipTicket(SECRET, { ...subject, publicationId: USER }, NOW)
    await expect(verifyClipTicket(SECRET, `${version}.${other.split('.')[1]}.${signature}`, NOW)).resolves.toBeNull()
  })

  it('is never a ticket of another kind made under the same key, even one that carries a clip ticket’s claims', async () => {
    const live = await mintLiveTicket(SECRET, { orgId: ORG, userId: USER }, NOW)
    await expect(verifyClipTicket(SECRET, live, NOW)).resolves.toBeNull()
    // signed under the live socket's own key: only a key of the clip ticket's own would take it
    const claims = { o: ORG, p: PUBLICATION, b: BYTES, e: Math.floor(NOW / 1000) + 60 }
    await expect(verifyClipTicket(SECRET, await signTicket(SECRET, 'uwumat9 live ticket v1', claims), NOW)).resolves.toBeNull()
  })

  it('is refused when it is not one at all', async () => {
    for (const junk of ['', 'v1', 'v1..', 'v2.e30.AAAA', 'v1.not base64.AAAA', '.'.repeat(5)]) {
      await expect(verifyClipTicket(SECRET, junk, NOW), junk).resolves.toBeNull()
    }
  })

  it('is minted only for ids and a size that are what they say', async () => {
    await expect(mintClipTicket(SECRET, { ...subject, orgId: 'acme' }, NOW)).rejects.toThrow()
    await expect(mintClipTicket(SECRET, { ...subject, publicationId: '42f72757' }, NOW)).rejects.toThrow()
    for (const bytes of [0, -1, 1.5, Number.NaN]) {
      await expect(mintClipTicket(SECRET, { ...subject, bytes }, NOW), String(bytes)).rejects.toThrow()
    }
  })
})
