import { describe, expect, it } from 'vitest'

import { NOTE_TOLERANCE_MS, noteKey, readNote, writeNote } from './note'

const SECRET = Uint8Array.from({ length: 32 }, (_, i) => i)
const NOW = Date.UTC(2026, 11, 25, 9, 0, 0)
const BOUND = ['GET', '/overview?tab=runs']

describe('a signed note', () => {
  it('gives its claims back to whoever holds the key and names what it stands for', async () => {
    const key = await noteKey(SECRET, 'forward')
    const note = await writeNote(key, { claims: '["a","b"]', bound: BOUND, now: NOW })
    expect(await readNote(key, note, { bound: BOUND, now: NOW })).toEqual({
      ok: true,
      claims: '["a","b"]',
    })
  })

  it('is one header’s worth of plain characters, whatever is in it', async () => {
    const key = await noteKey(SECRET, 'forward')
    const note = await writeNote(key, { claims: 'مصر\r\nx: y', bound: BOUND, now: NOW })
    expect(note).toMatch(/^[A-Za-z0-9._-]+$/)
    expect(await readNote(key, note, { bound: BOUND, now: NOW })).toEqual({
      ok: true,
      claims: 'مصر\r\nx: y',
    })
  })

  it('is refused for anything but what it stands for', async () => {
    const key = await noteKey(SECRET, 'forward')
    const note = await writeNote(key, { claims: 'x', bound: BOUND, now: NOW })
    for (const bound of [
      ['POST', '/overview?tab=runs'],
      ['GET', '/overview'],
      ['GET'],
      ['GET/overview?tab=runs', ''],
    ]) {
      expect(await readNote(key, note, { bound, now: NOW })).toEqual({ ok: false, why: 'altered' })
    }
  })

  it('is refused with any part of it changed', async () => {
    const key = await noteKey(SECRET, 'forward')
    const note = await writeNote(key, { claims: '["203.0.113.9"]', bound: BOUND, now: NOW })
    const [version, at, claims, seal] = note.split('.') as [string, string, string, string]
    const later = (Number.parseInt(at, 36) + 1000).toString(36)
    const other = Buffer.from('["198.51.100.1"]').toString('base64url')
    const flipped = `${seal.slice(0, -2)}${seal.at(-2) === 'A' ? 'B' : 'A'}${seal.at(-1)}`
    for (const forged of [
      `${version}.${later}.${claims}.${seal}`,
      `${version}.${at}.${other}.${seal}`,
      `${version}.${at}.${claims}.${flipped}`,
    ]) {
      expect(await readNote(key, forged, { bound: BOUND, now: NOW })).toEqual({
        ok: false,
        why: 'altered',
      })
    }
  })

  it('is refused when there is none, or it is no note', async () => {
    const key = await noteKey(SECRET, 'forward')
    expect(await readNote(key, null, { bound: BOUND, now: NOW })).toEqual({
      ok: false,
      why: 'missing',
    })
    const note = await writeNote(key, { claims: 'x', bound: BOUND, now: NOW })
    for (const text of [
      '',
      'v1',
      note.replace(/^v1/, 'v2'),
      `${note}.more`,
      note.replace(/\./g, '~'),
      'v1.!!.eA.eA',
      'v1.1.eA.eA',
    ]) {
      expect(await readNote(key, text, { bound: BOUND, now: NOW })).toEqual({
        ok: false,
        why: 'altered',
      })
    }
  })

  it('lasts a minute on either side of the clock, and says it is stale only to who could write one', async () => {
    const key = await noteKey(SECRET, 'forward')
    const note = await writeNote(key, { claims: 'x', bound: BOUND, now: NOW })
    expect(NOTE_TOLERANCE_MS).toBe(60_000)
    for (const now of [NOW - 60_000, NOW + 60_000])
      expect((await readNote(key, note, { bound: BOUND, now })).ok).toBe(true)
    for (const now of [NOW - 60_001, NOW + 60_001])
      expect(await readNote(key, note, { bound: BOUND, now })).toEqual({ ok: false, why: 'stale' })
    const forged = note.replace(/.$/, (last) => (last === 'A' ? 'E' : 'A'))
    expect(await readNote(key, forged, { bound: BOUND, now: NOW + 3_600_000 })).toEqual({
      ok: false,
      why: 'altered',
    })
  })

  it('opens only the door its key was made for, and only with this installation’s secret', async () => {
    const forward = await noteKey(SECRET, 'forward')
    const note = await writeNote(forward, { claims: 'x', bound: BOUND, now: NOW })
    const edge = await noteKey(SECRET, 'edge')
    const elsewhere = await noteKey(
      SECRET.map((byte) => byte ^ 1),
      'forward',
    )
    for (const key of [edge, elsewhere])
      expect(await readNote(key, note, { bound: BOUND, now: NOW })).toEqual({
        ok: false,
        why: 'altered',
      })
  })
})
