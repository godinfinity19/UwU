import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { databaseHome, databasePhase, findDatabaseHome, getServiceRoleKey, isSupabaseConfigured } from '@/lib/env'

const OWN = { url: 'https://data.example.com', anonKey: 'own-anon', serviceKey: 'own-service', doorKey: 'own-door' }
const SUPABASE = { url: 'https://project.supabase.co', anonKey: 'old-anon', serviceKey: 'old-service' }

const own = (value: unknown = OWN) => vi.stubEnv('OWN_DATABASE', typeof value === 'string' ? value : JSON.stringify(value))

beforeEach(() => {
  vi.stubEnv('DATABASE_PHASE', '')
  vi.stubEnv('OWN_DATABASE', '')
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', SUPABASE.url)
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', SUPABASE.anonKey)
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SUPABASE.serviceKey)
})
afterEach(() => vi.unstubAllEnvs())

describe('the database of the phase', () => {
  it('is Supabase’s, with no door key, while the setting is absent', () => {
    expect(databasePhase()).toBe('supabase')
    expect(databaseHome()).toEqual(SUPABASE)
  })

  it('stays Supabase’s while the setting is absent even with our own already set', () => {
    own()
    expect(databaseHome()).toEqual(SUPABASE)
  })

  it.each(['own', 'moving'])('is our own in the phase %s', (phase) => {
    vi.stubEnv('DATABASE_PHASE', phase)
    own()
    expect(databaseHome()).toEqual(OWN)
    expect(getServiceRoleKey()).toBe('own-service')
  })

  it('takes our own without a door key, over http, from a name inside the server', () => {
    vi.stubEnv('DATABASE_PHASE', 'own')
    own({ url: 'http://gateway:8000/', anonKey: 'a', serviceKey: 's' })
    expect(databaseHome()).toEqual({ url: 'http://gateway:8000', anonKey: 'a', serviceKey: 's' })
  })

  it.each(['http://localhost:54321', 'http://127.0.0.1:8000', 'http://[::1]:8000'])('takes %s on this machine', (url) => {
    vi.stubEnv('DATABASE_PHASE', 'own')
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
  ])('is not configured in own with %s, and never falls back to Supabase', (_what, value) => {
    vi.stubEnv('DATABASE_PHASE', 'own')
    own(value)
    expect(findDatabaseHome()).toBeNull()
    expect(isSupabaseConfigured()).toBe(false)
    expect(() => databaseHome()).toThrow(/not configured/)
  })

  it('names no value in its refusal', () => {
    vi.stubEnv('DATABASE_PHASE', 'own')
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

  it('needs no service key until privileged work asks for it', () => {
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '')
    expect(databaseHome().serviceKey).toBeNull()
    expect(() => getServiceRoleKey()).toThrow(/SUPABASE_SERVICE_ROLE_KEY/)
  })
})
