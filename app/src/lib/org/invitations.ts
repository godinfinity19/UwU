import 'server-only'

import { randomBytes } from 'node:crypto'

import { fail, readFailed, saveFailed, type Failure } from '@/lib/action-result'
import type { MessageKey } from '@/lib/messages'
import { MEMBER_ROLES, asRole, canInviteAs, type MemberRole } from '@/lib/org/types'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import type { Invitation } from '@/types/db'

/**
 * Invitations are capabilities: a link that lets whoever holds it join one
 * organization, with one role, once, before it expires.
 *
 * ## The one service-role read without an org filter
 *
 * Every other service-role query is scoped by `org_id` (ISSUES `SEC-24`). The
 * read in `checkInvitation` cannot be: the person holding the link belongs to
 * no organization yet, and the organization is what the read finds. The token
 * is the key instead — 24 random bytes, single use, expiring, and readable by
 * no client role since migration 0017 (`SEC-37`). A token becomes an
 * organization here and nowhere else; every write that follows is scoped to
 * the `org_id` this returns.
 *
 * ## An invitation is worth what its sender may still give
 *
 * A link opens a workspace on its sender's authority, so it stands only while
 * the sender is a member whose role could send it today. Otherwise an admin who
 * invites an address of their own walks back in after being removed. The door
 * (`checkInvitation`) asks every time, and a removal or a lower role ends the
 * pending links at once (`endInvitationsFrom`), so the roster tells the truth.
 */

const TOKEN_BYTES = 24
/** `TOKEN_BYTES` as base64url. A string of any other shape was not minted here and is never looked up. */
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{32}$/

/** A fresh single-use token for a new invitation. */
export function newInvitationToken(): string {
  return randomBytes(TOKEN_BYTES).toString('base64url')
}

export function isInvitationToken(value: string): boolean {
  return TOKEN_SHAPE.test(value)
}

/** Why an invitation cannot be accepted, as the keys the invite page shows. */
export const INVITATION_PROBLEMS = [
  'invite.err.invalid',
  'invite.err.revoked',
  'invite.err.used',
  'invite.err.expired',
] as const satisfies readonly MessageKey[]
export type InvitationProblem = (typeof INVITATION_PROBLEMS)[number]

export type InvitationRecord = Pick<
  Invitation,
  'id' | 'org_id' | 'email' | 'role' | 'invited_by' | 'accepted_at' | 'revoked_at' | 'expires_at'
>

type Liveness = Pick<Invitation, 'accepted_at' | 'revoked_at' | 'expires_at'>

/**
 * What stops an invitation being accepted at `now`, or null when nothing does.
 * The same three conditions the claim in `acceptInvite` writes as SQL — a
 * revocation is named before a use, because it is the inviter's last word.
 */
export function invitationProblem(invite: Liveness, now: Date): Exclude<InvitationProblem, 'invite.err.invalid'> | null {
  if (invite.revoked_at) return 'invite.err.revoked'
  if (invite.accepted_at) return 'invite.err.used'
  if (new Date(invite.expires_at).getTime() <= now.getTime()) return 'invite.err.expired'
  return null
}

export type InvitationCheck =
  | { readonly ok: true; readonly invite: InvitationRecord }
  | { readonly ok: false; readonly problem: InvitationProblem | 'err.unexpected' }

/** Whether a sender with this role in the organization, none when they are gone from it, may still send `invited`. */
export function senderMayStill(senderRole: string | null | undefined, invited: string): boolean {
  return Boolean(senderRole) && canInviteAs(asRole(senderRole ?? null), asRole(invited))
}

/** What stops an invitation because of who sent it: nothing, a sender who could not send it any more, or no answer. */
async function senderProblem(invite: InvitationRecord): Promise<'invite.err.revoked' | 'err.unexpected' | null> {
  if (!invite.invited_by) return 'invite.err.revoked'

  const db = createSupabaseAdminClient()
  const { data: sender, error } = await db
    .from('memberships')
    .select('role')
    .eq('org_id', invite.org_id)
    .eq('user_id', invite.invited_by)
    .maybeSingle()
  if (error) return 'err.unexpected'
  return senderMayStill(sender?.role, invite.role) ? null : 'invite.err.revoked'
}

/**
 * A pending invitation to `email` that the door would refuse, ended, so it does not stand in the way of a new one
 * to that address. A failure when that could not be told or written; null when nothing is left in the way of it.
 */
export async function endDeadInvitationTo(orgId: string, email: string, now: Date = new Date()): Promise<Failure | null> {
  const db = createSupabaseAdminClient()
  const { data: pending, error } = await db
    .from('invitations')
    .select('id, org_id, email, role, invited_by, accepted_at, revoked_at, expires_at')
    .eq('org_id', orgId)
    .eq('email', email)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .maybeSingle()
  if (error) return readFailed('invite', 'invitations', error)
  if (!pending) return null
  const problem = invitationProblem(pending, now) ?? (await senderProblem(pending))
  if (problem === 'err.unexpected') return fail(problem)
  if (!problem) return null

  const ended = await db
    .from('invitations')
    .update({ revoked_at: now.toISOString() })
    .eq('id', pending.id)
    .eq('org_id', orgId)
    .is('accepted_at', null)
    .is('revoked_at', null)
  return ended.error ? saveFailed(ended.error) : null
}

/**
 * The invitation `token` names, if it can still be accepted at `now` — or why
 * not. A database that cannot answer is `err.unexpected`, never "invalid
 * link": an outage must not read as the inviter's mistake.
 */
export async function checkInvitation(token: string, now: Date = new Date()): Promise<InvitationCheck> {
  if (!isInvitationToken(token)) return { ok: false, problem: 'invite.err.invalid' }

  const db = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — the token is the key; the org is what this read finds (ADR-066)
  const { data, error } = await db
    .from('invitations')
    .select('id, org_id, email, role, invited_by, accepted_at, revoked_at, expires_at')
    .eq('token', token)
    .maybeSingle()
  if (error) return { ok: false, problem: 'err.unexpected' }
  if (!data) return { ok: false, problem: 'invite.err.invalid' }

  const problem = invitationProblem(data, now) ?? (await senderProblem(data))
  return problem ? { ok: false, problem } : { ok: true, invite: data }
}

/**
 * End the pending invitations `userId` had sent into `orgId` that `role` could not send; no role
 * is a person who has left, whose every link ends. Says how many. A database that refuses is
 * logged and counts none: the membership has already changed, and the door refuses those links.
 */
export async function endInvitationsFrom(orgId: string, userId: string, role: MemberRole | null): Promise<number> {
  const beyondThem = MEMBER_ROLES.filter((given) => !role || !canInviteAs(role, given))
  if (beyondThem.length === 0) return 0

  const db = createSupabaseAdminClient()
  const { data: ended, error } = await db
    .from('invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('org_id', orgId)
    .eq('invited_by', userId)
    .in('role', beyondThem)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .select('id')
  if (!error) return ended.length

  console.warn(`[org] the invitations a person had sent could not be ended: ${error.code} ${error.message}`)
  return 0
}
