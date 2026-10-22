import { describe, expect, it, vi } from 'vitest'

import { authenticateTick, secretsMatch } from './tick-auth'

const ORG = '00000000-0000-0000-0000-000000000001'
const SECRET = 'rf_' + 'a'.repeat(40)

describe('authenticateTick (SEC-4)', () => {
  it('accepts the right secret for the named org and never reads another vault row', async () => {
    const lookup = vi.fn(async (orgId: string) => (orgId === ORG ? SECRET : null))
    await expect(authenticateTick(SECRET, { orgId: ORG }, lookup)).resolves.toEqual({ ok: true, orgId: ORG })
    expect(lookup).toHaveBeenCalledTimes(1)
    expect(lookup).toHaveBeenCalledWith(ORG)
  })

  it('refuses before any lookup when the header is missing', async () => {
    const lookup = vi.fn(async () => SECRET)
    await expect(authenticateTick(null, { orgId: ORG }, lookup)).resolves.toEqual({
      ok: false,
      reason: 'missing_secret',
    })
    expect(lookup).not.toHaveBeenCalled()
  })

  it.each([undefined, null, {}, { orgId: 'not-a-uuid' }, { orgId: 42 }, 'string'])(
    'refuses before any lookup when the body is %j',
    async (body) => {
      const lookup = vi.fn(async () => SECRET)
      await expect(authenticateTick(SECRET, body, lookup)).resolves.toEqual({ ok: false, reason: 'bad_body' })
      expect(lookup).not.toHaveBeenCalled()
    },
  )

  it('refuses an org that has no pipeline secret configured', async () => {
    await expect(authenticateTick(SECRET, { orgId: ORG }, async () => null)).resolves.toEqual({
      ok: false,
      reason: 'no_secret_configured',
    })
  })

  it('refuses a wrong secret, including one that is a prefix of the right one', async () => {
    await expect(authenticateTick(SECRET.slice(0, -1), { orgId: ORG }, async () => SECRET)).resolves.toEqual({
      ok: false,
      reason: 'secret_mismatch',
    })
    await expect(authenticateTick('x'.repeat(SECRET.length), { orgId: ORG }, async () => SECRET)).resolves.toEqual({
      ok: false,
      reason: 'secret_mismatch',
    })
  })
})

describe('secretsMatch', () => {
  it('is false for different lengths and true only for identical bytes', () => {
    expect(secretsMatch('abc', 'abcd')).toBe(false)
    expect(secretsMatch('abc', 'abd')).toBe(false)
    expect(secretsMatch('abc', 'abc')).toBe(true)
  })
})
