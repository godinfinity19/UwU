import { describe, expect, it } from 'vitest'

import { noteKey, writeNote } from './note'
import { readPassage, writePassage, type Passage } from './passage'

const SECRET = Uint8Array.from({ length: 32 }, (_, i) => i)
const NOW = Date.UTC(2026, 11, 25, 9, 0, 0)
const ASKED = { method: 'POST', target: '/runs?tab=clips', now: NOW } as const
const PASSAGE: Passage = {
  host: 'dashboard.example.com',
  scheme: 'https',
  address: '203.0.113.9',
  country: 'EG',
  unwraps: true,
}

describe('what the Worker says of a request it passes on', () => {
  it('arrives as it was said', async () => {
    const key = await noteKey(SECRET, 'forward')
    const note = await writePassage(key, PASSAGE, ASKED)
    expect(await readPassage(key, note, ASKED)).toEqual({ ok: true, passage: PASSAGE })
  })

  it('holds a visitor Cloudflare named no address or country for', async () => {
    const key = await noteKey(SECRET, 'forward')
    const quiet: Passage = { ...PASSAGE, address: '', country: '', unwraps: false }
    expect(await readPassage(key, await writePassage(key, quiet, ASKED), ASKED)).toEqual({
      ok: true,
      passage: quiet,
    })
  })

  it('is refused for another method, path or query, a minute later, and when there is none', async () => {
    const key = await noteKey(SECRET, 'forward')
    const note = await writePassage(key, PASSAGE, ASKED)
    const altered = { ok: false, why: 'altered' }
    expect(await readPassage(key, note, { ...ASKED, method: 'GET' })).toEqual(altered)
    expect(await readPassage(key, note, { ...ASKED, target: '/runs?tab=insights' })).toEqual(
      altered,
    )
    expect(await readPassage(key, note, { ...ASKED, now: NOW + 61_000 })).toEqual({
      ok: false,
      why: 'stale',
    })
    expect(await readPassage(key, null, ASKED)).toEqual({ ok: false, why: 'missing' })
  })

  it('is refused when what was sealed is no passage, as another release might seal one', async () => {
    const key = await noteKey(SECRET, 'forward')
    const bound = [ASKED.method, ASKED.target]
    const odd = [
      '',
      'null',
      '{}',
      '[]',
      '["h","https","","",true,"more"]',
      '["h","ftp","","",true]',
      '["","https","","",true]',
      '["h","https",1,"",true]',
      '["h","https","","","yes"]',
    ]
    for (const claims of odd) {
      const note = await writeNote(key, { claims, bound, now: NOW })
      expect(await readPassage(key, note, ASKED)).toEqual({ ok: false, why: 'altered' })
    }
  })

  it('is refused under the key of the other door', async () => {
    const note = await writePassage(await noteKey(SECRET, 'edge'), PASSAGE, ASKED)
    expect(await readPassage(await noteKey(SECRET, 'forward'), note, ASKED)).toEqual({
      ok: false,
      why: 'altered',
    })
  })
})
