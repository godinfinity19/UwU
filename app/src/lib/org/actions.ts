'use server'

import { randomBytes } from 'node:crypto'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { fail, readFailed, saveFailed, succeed, type ActionResult } from '@/lib/action-result'
import { zoneCookieOptions } from '@/lib/env'
import { ORG_COOKIE, getActiveOrg, listMemberships, type ActiveOrg } from '@/lib/org/active'
import {
  checkInvitation,
  endInvitationsFrom,
  invitationProblem,
  newInvitationToken,
  type InvitationRecord,
  endDeadInvitationTo,
} from '@/lib/org/invitations'
import { asRole, can, canInviteAs, canRemoveMember, type Capability, type MemberRole } from '@/lib/org/types'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { IDEMPOTENT } from '@/lib/supabase/fetch'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { INVALID_PARAMETER_VALUE, UNIQUE_VIOLATION } from '@/lib/supabase/sqlstate'
import type { Organization } from '@/types/db'

/**
 * Everything that changes an organization, its roster, or which one you are
 * looking at.
 *
 * ## The rules every action here follows
 *
 * 1. **Re-resolve the actor on the server.** No action trusts an org id, a role
 *    or a user id from the client: `getActiveOrg()` runs again inside each one.
 * 2. **These are the only writers.** Since migration 0017 no client role may
 *    write `organizations`, `memberships` or `invitations`, or call
 *    `provision_org()`; the writes below use the service role AFTER the
 *    checks, so the checks are the whole defence — `can()` for the capability,
 *    `canInviteAs` / `canRemoveMember` for whose role it touches (ISSUES
 *    `SEC-37`, `SEC-38`, `SEC-39`).
 * 3. **The service-role client is created where it queries.** Semgrep's
 *    tenancy rule (`no-admin-client-query-without-org-filter`) only sees a
 *    client assigned from `createSupabaseAdminClient()` in the same function;
 *    one passed in as a parameter or carried on an object is a query nothing
 *    checks. Every query either carries `.eq('org_id', …)` or says, on the line
 *    above it, why it cannot (`nosemgrep` + the reason).
 * 4. **Answer with what happened.** A key and params (ADR-057), and a write
 *    that matched no row is `err.notFound`, never a success over nothing.
 */

/** Postgres raises this from `guard_last_owner()` (migration 0013). */
const LAST_OWNER = /at least one owner/i

/**
 * PostgREST's answer for a function it does not know by these arguments: a database without
 * migration 0037 yet, or a schema cache that has not read it.
 */
const NO_SUCH_FUNCTION = 'PGRST202'

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/)
const nameSchema = z.string().trim().min(2).max(80)
const roleSchema = z.enum(['owner', 'admin', 'member', 'viewer'])
const idSchema = z.string().uuid()

/* The org cookie must carry the SAME Domain as the session cookie, or the
   selection is lost on the apex → dashboard hop while the session survives —
   which reads as "the switcher randomly resets" rather than as a cookie bug. */
const cookieOptions = {
  ...zoneCookieOptions(),
  httpOnly: true,
  maxAge: 60 * 60 * 24 * 365,
}

/** A failed roster write: the last-owner guard by name, anything else as the database said it. */
function writeFailed(error: { message: string }): ActionResult {
  return LAST_OWNER.test(error.message) ? fail('team.err.lastOwner') : saveFailed(error)
}

/** `ilike` without wildcards: an email's `_` must match an underscore, not any character. */
function likeLiteral(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`)
}

/** The signed-in caller in their active org, holding `capability` — or the refusal to return. */
async function actorWith(capability: Capability): Promise<ActiveOrg | ActionResult> {
  const supabase = await createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return fail('err.signIn')
  if (!can(active.role, capability)) return fail('err.forbidden')
  return active
}

function isRefusal(value: ActiveOrg | ActionResult): value is ActionResult {
  return 'ok' in value
}

/* ── switching ───────────────────────────────────────────────────────────── */

/**
 * Point this browser at another organization. `getActiveOrg` already ignores a
 * cookie naming an org you are not in; refusing here too turns a silent no-op
 * into a message.
 */
export async function switchOrg(orgId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return fail('err.signIn')

  const orgs = await listMemberships(user.id)
  if (!orgs.some((o) => o.id === orgId)) return fail('org.err.notMember')

  const cookieStore = await cookies()
  cookieStore.set(ORG_COOKIE, orgId, cookieOptions)
  revalidatePath('/', 'layout')
  return succeed('org.switched')
}

/* ── creating ────────────────────────────────────────────────────────────── */

/**
 * Create a new organization and switch into it. `provision_org()` (SECURITY
 * DEFINER) creates the organization, its owner membership and the per-org rows
 * older tables expect, in one statement that cannot forget one of them, and
 * once for each request key the dialog sends (ADR-194): a press again after an
 * answer that was lost chooses the organization it made.
 */
export async function createOrg(formData: FormData): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return fail('err.signIn')

  const request = idSchema.safeParse(formData.get('request'))
  if (!request.success) return fail('err.invalid')

  const name = nameSchema.safeParse(formData.get('name'))
  if (!name.success) return fail('org.err.name')

  const rawSlug = String(formData.get('slug') ?? '').trim()
  const slug = slugSchema.safeParse(rawSlug || slugify(name.data))
  if (!slug.success) return fail('org.err.slug')

  const { data, error } = await provisionOrg({ p_name: name.data, p_slug: slug.data, p_owner: user.id }, request.data)
  // the slug's unique index is the answer to "is it taken" — a read before the insert would only race it
  if (error?.code === UNIQUE_VIOLATION) return fail('org.err.slugTaken')
  if (error?.code === INVALID_PARAMETER_VALUE) return fail('err.invalid')
  if (error) return writeFailed(error)

  const newId = typeof data === 'string' ? data : null
  if (newId) (await cookies()).set(ORG_COOKIE, newId, cookieOptions)

  revalidatePath('/', 'layout')
  return succeed('org.created', { name: name.data })
}

/**
 * `provision_org` under the request's key (migration 0037), marked idempotent: asked again, the database answers with
 * the organization that key made, so the network's retry may send it twice. A database without the keyed door yet is
 * asked as before, once and unmarked, and the log says so; that fallback goes once production has 0037 (W-248).
 */
async function provisionOrg(
  args: { p_name: string; p_slug: string; p_owner: string },
  request: string,
): Promise<{ data: unknown; error: { code?: string; message: string } | null }> {
  const db = createSupabaseAdminClient()
  const keyed = await db
    .rpc('provision_org', { ...args, p_request_key: request })
    .setHeader(IDEMPOTENT.header, IDEMPOTENT.value)
  if (keyed.error?.code !== NO_SUCH_FUNCTION) return keyed
  console.warn(
    `[org] request ${request}: the database has no keyed provision_org yet (migration 0037), so it is sent once, without its key`,
  )
  return db.rpc('provision_org', args)
}

/** Latin-ish slug from an Arabic name falls back to a random handle, not to junk. */
function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base.length >= 3 ? base.slice(0, 38) : `org-${randomBytes(4).toString('hex')}`
}

/* ── the organization ────────────────────────────────────────────────────── */

export async function updateOrg(formData: FormData): Promise<ActionResult> {
  const a = await actorWith('org.rename')
  if (isRefusal(a)) return a

  const name = nameSchema.safeParse(formData.get('name'))
  if (!name.success) return fail('org.err.name')

  const patch: Partial<Pick<Organization, 'name' | 'slug'>> = { name: name.data }
  const rawSlug = String(formData.get('slug') ?? '').trim()
  if (rawSlug && rawSlug !== a.org.slug) {
    const slug = slugSchema.safeParse(rawSlug)
    if (!slug.success) return fail('org.err.slug')
    patch.slug = slug.data
  }

  const db = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — the organization's own row: its id IS the org filter
  const { error } = await db.from('organizations').update(patch).eq('id', a.orgId)
  if (error) return error.code === UNIQUE_VIOLATION ? fail('org.err.slugTaken') : writeFailed(error)

  revalidatePath('/', 'layout')
  return succeed('org.saved')
}

/* ── invitations ─────────────────────────────────────────────────────────── */

/**
 * Invite someone by email.
 *
 * **No email is sent, and the answer says so.** There is no mail transport in
 * this product; what this creates is a real row with a single-use token, and
 * the link goes back to the inviter — the only person entitled to see it —
 * to pass on however they like.
 */
export async function inviteMember(formData: FormData): Promise<ActionResult> {
  const a = await actorWith('org.invite')
  if (isRefusal(a)) return a

  const email = z.string().trim().toLowerCase().email().safeParse(formData.get('email') ?? '')
  if (!email.success) return fail('team.err.email')

  const role = roleSchema.safeParse(formData.get('role') ?? 'member')
  if (!role.success) return fail('team.err.role')
  if (!canInviteAs(a.role, role.data)) return fail('team.err.inviteOwner')

  /* Already inside? Then this is not an invitation, it is a no-op wearing one. A read that fails stops here
     instead of switching the check off (ADR-102 decision 5). */
  const db = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — found by email only to ask whether they are in THIS org; nothing about them reaches the caller
  const { data: profile, error: profileError } = await db.from('profiles').select('user_id').ilike('email', likeLiteral(email.data)).maybeSingle()
  if (profileError) return readFailed('invite', 'profiles', profileError)
  if (profile?.user_id) {
    const { data: already, error: memberError } = await db
      .from('memberships')
      .select('id')
      .eq('org_id', a.orgId)
      .eq('user_id', profile.user_id)
      .maybeSingle()
    if (memberError) return readFailed('invite', 'memberships', memberError)
    if (already) return fail('team.err.alreadyMember')
  }

  const inTheWay = await endDeadInvitationTo(a.orgId, email.data)
  if (inTheWay) return inTheWay

  const token = newInvitationToken()
  const { error } = await db.from('invitations').insert({
    org_id: a.orgId,
    email: email.data,
    role: role.data,
    token,
    invited_by: a.userId,
  })
  if (error) return error.code === UNIQUE_VIOLATION ? fail('team.err.pendingExists') : writeFailed(error)

  revalidatePath('/team')
  return succeed('team.invited', { link: `/invite/${token}` })
}

export async function revokeInvite(id: string): Promise<ActionResult> {
  const a = await actorWith('org.invite')
  if (isRefusal(a)) return a

  const inviteId = idSchema.safeParse(id)
  if (!inviteId.success) return fail('err.invalid')

  const db = createSupabaseAdminClient()
  const { data: invite } = await db
    .from('invitations')
    .select('role')
    .eq('id', inviteId.data)
    .eq('org_id', a.orgId)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .maybeSingle()
  if (!invite) return fail('err.notFound')
  // an admin cannot see an owner invitation's link, so cannot revoke it either
  if (!canInviteAs(a.role, asRole(invite.role))) return fail('err.forbidden')

  const { error, count } = await db
    .from('invitations')
    .update({ revoked_at: new Date().toISOString() }, { count: 'exact' })
    .eq('id', inviteId.data)
    .eq('org_id', a.orgId)
    .is('accepted_at', null)
    .is('revoked_at', null)
  if (error) return writeFailed(error)
  if (!count) return fail('err.notFound')

  revalidatePath('/team')
  return succeed('team.revoked')
}

/**
 * Accept an invitation as the signed-in user.
 *
 * The token is the capability — 24 random bytes, single use, expiring — so the
 * session's email need not match the invited one (people are invited at work
 * and sign in personally). `checkInvitation` turns the token into an
 * organization once; the claim and the membership are scoped to that `org_id`.
 */
export async function acceptInvite(token: string): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return fail('err.signIn')

  const check = await checkInvitation(token)
  if (!check.ok) return fail(check.problem)

  const refused = (await claim(check.invite, user.id)) ?? (await join(check.invite, user.id))
  if (refused) return refused

  const cookieStore = await cookies()
  cookieStore.set(ORG_COOKIE, check.invite.org_id, cookieOptions)
  revalidatePath('/', 'layout')
  return succeed('invite.joined')
}

/**
 * Make the invitation this person's: one conditional update that only matches
 * a live invitation, so two people pressing Accept at once cannot both join on
 * one token. Null once it is theirs; otherwise the refusal, with the reason
 * read back — it was used, revoked or expired between the check and the claim.
 *
 * A miss is a refusal even when the winner was this same person (a double
 * press — the first one is already joining). An accepted invitation never
 * grants a membership a second time: if it did, a member removed after joining
 * could walk back in through the same link.
 */
async function claim(invite: InvitationRecord, userId: string): Promise<ActionResult | null> {
  const db = createSupabaseAdminClient()
  const now = new Date()
  const { data: claimed, error } = await db
    .from('invitations')
    .update({ accepted_at: now.toISOString(), accepted_by: userId })
    .eq('id', invite.id)
    .eq('org_id', invite.org_id)
    .is('accepted_at', null)
    .is('revoked_at', null)
    .gt('expires_at', now.toISOString())
    .select('id')
    .maybeSingle()
  if (error) return writeFailed(error)
  if (claimed) return null

  const { data: after } = await db
    .from('invitations')
    .select('accepted_at, revoked_at, expires_at')
    .eq('id', invite.id)
    .eq('org_id', invite.org_id)
    .maybeSingle()
  return fail(after ? (invitationProblem(after, new Date()) ?? 'invite.err.used') : 'invite.err.invalid')
}

/**
 * Write the membership a claimed invitation grants. If it cannot be written the
 * claim is released, so the link still works; should the release fail as well,
 * the invitation reads as used and the inviter makes a new one.
 */
async function join(invite: InvitationRecord, userId: string): Promise<ActionResult | null> {
  const db = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — an insert has no rows to filter; the row carries the claimed invitation's org_id
  const { error } = await db.from('memberships').upsert(
    { org_id: invite.org_id, user_id: userId, role: invite.role },
    { onConflict: 'org_id,user_id', ignoreDuplicates: true },
  )
  if (!error) return null

  await db
    .from('invitations')
    .update({ accepted_at: null, accepted_by: null })
    .eq('id', invite.id)
    .eq('org_id', invite.org_id)
    .eq('accepted_by', userId)
  return writeFailed(error)
}

/* ── membership changes ──────────────────────────────────────────────────── */

/** The target's membership in the actor's org, after refusing to act on the actor themselves. */
async function targetOf(a: ActiveOrg, userId: string): Promise<{ role: MemberRole } | ActionResult> {
  const id = idSchema.safeParse(userId)
  if (!id.success) return fail('err.invalid')
  // your own membership is changed by another owner, never by yourself from here
  if (id.data === a.userId) return fail('team.err.self')
  const db = createSupabaseAdminClient()
  const { data } = await db.from('memberships').select('role').eq('org_id', a.orgId).eq('user_id', id.data).maybeSingle()
  return data ? { role: asRole(data.role) } : fail('err.notFound')
}

function isTarget(value: { role: MemberRole } | ActionResult): value is { role: MemberRole } {
  return !('ok' in value)
}

export async function removeMember(userId: string): Promise<ActionResult> {
  const a = await actorWith('org.removeMember')
  if (isRefusal(a)) return a

  const target = await targetOf(a, userId)
  if (!isTarget(target)) return target
  if (!canRemoveMember(a.role, target.role)) return fail('err.forbidden')

  const db = createSupabaseAdminClient()
  const { error, count } = await db
    .from('memberships')
    .delete({ count: 'exact' })
    .eq('org_id', a.orgId)
    .eq('user_id', userId)
    .eq('role', target.role)
  if (error) return writeFailed(error)
  if (!count) return fail('err.notFound')

  const ended = await endInvitationsFrom(a.orgId, userId, null)
  revalidatePath('/team')
  return succeed(ended > 0 ? 'team.removedAndInvites' : 'team.removed')
}

export async function changeRole(userId: string, role: MemberRole): Promise<ActionResult> {
  const a = await actorWith('org.changeRole')
  if (isRefusal(a)) return a

  const next = roleSchema.safeParse(role)
  if (!next.success) return fail('team.err.role')

  const target = await targetOf(a, userId)
  if (!isTarget(target)) return target

  const db = createSupabaseAdminClient()
  const { error, count } = await db
    .from('memberships')
    .update({ role: next.data }, { count: 'exact' })
    .eq('org_id', a.orgId)
    .eq('user_id', userId)
  if (error) return writeFailed(error)
  if (!count) return fail('err.notFound')

  const ended = await endInvitationsFrom(a.orgId, userId, next.data)
  revalidatePath('/team')
  return succeed(ended > 0 ? 'team.roleChangedAndInvites' : 'team.roleChanged')
}
