import { afterEach, describe, expect, it, vi } from 'vitest'

import { parseUserIds } from '@/lib/env'

import { isPlatformAdmin } from './admins'

const OWNER = '2b6f0cfa-6a3e-4a8e-9a57-3f1b2c4d5e6f'
const OTHER = '9d1e2f3a-4b5c-4d6e-8f70-81a2b3c4d5e6'

describe('the platform-admin allowlist (SEC-40)', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('admits nobody when it is not set — fail closed', () => {
    vi.stubEnv('PLATFORM_ADMIN_USER_IDS', '')
    expect(isPlatformAdmin(OWNER)).toBe(false)
  })

  it('admits exactly the listed ids, in any case and with commas or spaces', () => {
    vi.stubEnv('PLATFORM_ADMIN_USER_IDS', ` ${OWNER.toUpperCase()} ,  `)
    expect(isPlatformAdmin(OWNER)).toBe(true)
    expect(isPlatformAdmin(OTHER)).toBe(false)
  })

  it('drops anything that is not a user id, so a typo can only shrink the list', () => {
    expect([...parseUserIds(`owner@uwumat9.com, *, ${OTHER} not-a-uuid`)]).toEqual([OTHER])
    expect(parseUserIds(undefined).size).toBe(0)
  })
})
