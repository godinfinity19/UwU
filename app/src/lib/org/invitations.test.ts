import { describe, expect, it } from 'vitest'

import { checkInvitation, invitationProblem, isInvitationToken, newInvitationToken } from './invitations'

describe('invitation tokens', () => {
  it('mints tokens of the one shape it will look up, never the same twice', () => {
    const a = newInvitationToken()
    const b = newInvitationToken()
    expect(a).toHaveLength(32)
    expect(isInvitationToken(a)).toBe(true)
    expect(isInvitationToken(b)).toBe(true)
    expect(a).not.toBe(b)
  })

  it('refuses anything that was not minted here', () => {
    for (const value of ['', 'short', `${'a'.repeat(31)}=`, `${'a'.repeat(31)}/`, `${'a'.repeat(31)}+`, ` ${'a'.repeat(31)}`, 'a'.repeat(33)]) {
      expect(isInvitationToken(value), JSON.stringify(value)).toBe(false)
    }
  })

  it('answers a malformed token without asking the database', async () => {
    // no Supabase is configured under Vitest: reaching the client would throw, not answer
    await expect(checkInvitation('../../etc/passwd')).resolves.toEqual({ ok: false, problem: 'invite.err.invalid' })
  })
})

describe('whether an invitation can still be accepted', () => {
  const now = new Date('2026-10-23T12:00:00Z')
  const live = { accepted_at: null, revoked_at: null, expires_at: '2026-10-30T12:00:00Z' }

  it('accepts a live invitation', () => {
    expect(invitationProblem(live, now)).toBeNull()
  })

  it('names a revocation before a use — it is the inviter’s last word', () => {
    expect(invitationProblem({ ...live, revoked_at: '2026-10-22T00:00:00Z', accepted_at: '2026-10-21T00:00:00Z' }, now)).toBe('invite.err.revoked')
    expect(invitationProblem({ ...live, accepted_at: '2026-10-21T00:00:00Z' }, now)).toBe('invite.err.used')
  })

  it('treats the expiry instant as expired, as the claim’s `expires_at > now` does', () => {
    expect(invitationProblem({ ...live, expires_at: now.toISOString() }, now)).toBe('invite.err.expired')
    expect(invitationProblem({ ...live, expires_at: '2026-10-23T12:00:01Z' }, now)).toBeNull()
  })
})
