import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { databaseHome, findDatabaseHome, getServiceRoleKey, isSupabaseConfigured } from '@/lib/env'
import { TEST_DATABASE as OWN } from '@/test/stub-database'

const own = (value: unknown = OWN) => vi.stubEnv('OWN_DATABASE', typeof value === 'string' ? value : JSON.stringify(value))

beforeEach(() => vi.stubEnv('OWN_DATABASE', ''))
afterEach(() => vi.unstubAllEnvs())

describe('the home of the database', () => {
  it('is the one its setting names', () => {
    own()
    expect(databaseHome()).toEqual(OWN)
    expect(getServiceRoleKey()).toBe('own-service')
  })

  it('is taken without a door key, over http, from a name inside the server', () => {
    own({ url: 'http://gateway:8000/', anonKey: 'a', serviceKey: 's' })
    expect(databaseHome()).toEqual({ url: 'http://gateway:8000', anonKey: 'a', serviceKey: 's' })
  })

  it.each(['http://localhost:54321', 'http://127.0.0.1:8000', 'http://[::1]:8000'])('takes %s on this machine', (url) => {
    own({ ...OWN, url })
    expect(isSupabaseConfigured()).toBe(true)
  })

  it.each([
    ['nothing', ''],
    ['not JSON', 'https://data.example.com'],
    ['a key missing', { url: OWN.url, anonKey: 'a' }],
    ['a key empty', { ...OWN, serviceKey: '' }],
    ['a door key empty', { ...OWN, doorKey: '' }],
    ['a member nobody reads', { ...OWN, doorkey: 'typo' }],
    ['http to a public name', { ...OWN, url: 'http://data.example.com' }],
    ['http to an IPv6 literal that is not this machine', { ...OWN, url: 'http://[2001:db8::1]' }],
    ['another scheme', { ...OWN, url: 'ftp://data.example.com' }],
    ['a path', { ...OWN, url: 'https://data.example.com/rest' }],
    ['a query', { ...OWN, url: 'https://data.example.com/?a=1' }],
    ['a password in the address', { ...OWN, url: 'https://u:p@data.example.com' }],
  ])('is not configured with %s', (_what, value) => {
    own(value)
    expect(findDatabaseHome()).toBeNull()
    expect(isSupabaseConfigured()).toBe(false)
    expect(() => databaseHome()).toThrow(/not configured/)
  })

  it('names no value in its refusal', () => {
    own({ ...OWN, url: 'http://data.example.com' })
    const said = (() => {
      try {
        databaseHome()
        return ''
      } catch (error) {
        return String(error)
      }
    })()
    expect(said).not.toMatch(/own-anon|own-service|own-door|data\.example/)
  })
})
