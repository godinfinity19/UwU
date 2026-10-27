import { describe, expect, it } from 'vitest'

import { MESSAGES } from '@/lib/messages'
import { isolate } from '@/lib/text'

import { decodeEngineError } from './error-codec'
import { encodeEngineError, engineErrorMessage, storedErrorMessage } from './errors'
import type { EngineError } from './port'

/** One of every kind an adapter can return — typed over all of them, so a new kind does not compile until it is here. */
const EVERY_KIND: Record<EngineError['kind'], EngineError> = {
  unreachable: { kind: 'unreachable', detail: 'fetch failed' },
  refused: { kind: 'refused', reason: 'unresolvable' },
  unauthorized: { kind: 'unauthorized' },
  forbidden: { kind: 'forbidden', detail: 'Permission denied' },
  rejected: { kind: 'rejected', status: 500, detail: 'Internal error' },
  malformed: { kind: 'malformed', detail: 'not JSON' },
  unsupported: { kind: 'unsupported', feature: 'choosing a Make team' },
  elsewhere: { kind: 'elsewhere', zones: ['us1.make.com', 'us2.make.com'] },
}

describe('a stored engine error', () => {
  it('reads back as the same error, for every kind', () => {
    for (const error of Object.values(EVERY_KIND)) expect(decodeEngineError(encodeEngineError(error))).toEqual(error)
  })

  it('keeps anything that is not an encoded error as its own text', () => {
    // what rows written before the errors were structured hold
    expect(decodeEngineError('unauthorized')).toEqual({ kind: 'text', text: 'unauthorized' })
    expect(decodeEngineError('rejected (500): Internal error')).toEqual({ kind: 'text', text: 'rejected (500): Internal error' })
    // JSON, but not an error the port knows
    expect(decodeEngineError('{"kind":"exploded"}')).toEqual({ kind: 'text', text: '{"kind":"exploded"}' })
    expect(decodeEngineError('{"kind":"rejected","status":"500","detail":"x"}').kind).toBe('text')
    expect(decodeEngineError('42')).toEqual({ kind: 'text', text: '42' })
  })
})

describe('the words for an engine error', () => {
  it('names a message that exists, with every placeholder it needs, for every kind', () => {
    for (const error of Object.values(EVERY_KIND)) {
      const { key, params } = engineErrorMessage(error)
      for (const locale of ['en', 'ar'] as const) {
        const placeholders = [...MESSAGES[locale][key].matchAll(/\{(\w+)\}/g)].map((m) => m[1])
        for (const name of placeholders) expect(params, `${error.kind} → ${key} needs {${name}}`).toHaveProperty(name as string)
      }
    }
  })

  it('isolates the engine’s own words, so an English reason keeps its order inside an Arabic sentence', () => {
    for (const error of Object.values(EVERY_KIND)) {
      const { params } = engineErrorMessage(error)
      for (const [name, value] of Object.entries(params ?? {})) {
        if (name === 'status') continue
        expect(String(value).startsWith('\u2068') && String(value).endsWith('\u2069'), `${error.kind}.${name}`).toBe(true)
      }
    }
  })

  it('tells a refused key from a refused request', () => {
    expect(engineErrorMessage(EVERY_KIND.unauthorized).key).toBe('engine.err.unauthorized')
    expect(engineErrorMessage(EVERY_KIND.forbidden)).toEqual({ key: 'engine.err.forbidden', params: { detail: isolate('Permission denied') } })
  })

  it('says which zones when there are some, and that there is no organization when there are none', () => {
    expect(engineErrorMessage(EVERY_KIND.elsewhere)).toEqual({ key: 'engine.err.elsewhere', params: { zones: isolate('us1.make.com, us2.make.com') } })
    expect(engineErrorMessage({ kind: 'elsewhere', zones: [] }).key).toBe('engine.err.noWorkspace')
  })

  it('words a stored error exactly as its action answered, and an old row as what it says', () => {
    expect(storedErrorMessage(EVERY_KIND.rejected)).toEqual(engineErrorMessage(EVERY_KIND.rejected))
    expect(storedErrorMessage({ kind: 'text', text: 'unauthorized' })).toEqual({ key: 'engine.err.text', params: { detail: isolate('unauthorized') } })
  })
})
