'use server'

import { randomBytes } from 'node:crypto'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { ORG_COOKIE, getActiveOrg, listMemberships, require_, type MemberRole } from '@/lib/org/active'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { zoneCookieOptions } from '@/lib/env'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import type { Organization } from '@/types/db'

/**
 * Everything that changes an organization, its roster, or which one you are
 * looking at.
 *
 * ## Two rules every action here follows
 *
 * 1. **Re-resolve the actor on the server.** No action trusts an org id, a role
 *    or a user id from the client. `getActiveOrg()` is called again inside each
 *    one — the browser can lie about all three, and an action that accepts the
 *    caller's word for its own permissions is not a permission check.
 *
 * 2. **Return what the server said.** Never a pre-written success string. Every
 *    failure path below carries the real reason, because the alternative — a
 *    green toast over a write that did not happen — is the exact failure the
 *    transplanted `Overlays.tsx` shipped with.
 */

export type ActionResult = { ok: boolean; message: string }

/** zod guarantees at least one issue on failure; the index does not. */
const issue = (e: z.ZodError): string => e.issues[0]?.message ?? 'Invalid value.'

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'Slug accepts lowercase Latin letters, numbers, and hyphens only (3 to 40 characters).')

const nameSchema = z.string().trim().min(2, 'Name is too short.').max(80, 'Name is too long.')

const roleSchema = z.enum(['owner', 'admin', 'member', 'viewer'])

/* The org cookie must carry the SAME Domain as the session cookie, or the
   selection is lost on the apex → dashboard hop while the session survives —
   which reads as "the switcher randomly resets" rather than as a cookie bug. */
const cookieOptions = {
  ...zoneCookieOptions(),
  httpOnly: true,
  maxAge: 60 * 60 * 24 * 365,
}

/* ── switching ───────────────────────────────────────────────────────────── */

/**
 * Point this browser at another organization.
 *
 * The membership check here is belt to `getActiveOrg`'s braces: that function
 * already refuses to honour a cookie naming an org you do not belong to, so a
 * forged cookie is inert either way. Refusing at the point of writing is still
 * worth it, because it turns a silent no-op into a message.
 */
export async function switchOrg(orgId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, message: 'Session expired. Please sign in again.' }

  const orgs = await listMemberships(user.id)
  if (!orgs.some((o) => o.id === orgId)) {
    return { ok: false, message: 'You are not a member of this organization.' }
  }

  const cookieStore = await cookies()
  cookieStore.set(ORG_COOKIE, orgId, cookieOptions)
  revalidatePath('/', 'layout')
  return { ok: true, message: 'Switched organization.' }
}

/* ── creating ────────────────────────────────────────────────────────────── */

/**
 * Create a new organization and switch into it.
 *
 * Delegates to the `provision_org` SQL function rather than inserting here,
 * because three tables declare `org_id … unique` (`settings`, `content_profile`,
 * `n8n_connections`) and `loadStudioData` reads them with `.maybeSingle()`. An
 * org created without those rows loads as a workspace where every derived value
 * has silently fallen back to a default — so provisioning has to be one
 * operation that cannot forget a row, not a checklist a caller is trusted with.
 */
export async function createOrg(formData: FormData): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, message: 'Session expired. Please sign in again.' }

  const name = nameSchema.safeParse(formData.get('name'))
  if (!name.success) return { ok: false, message: issue(name.error) }

  const rawSlug = String(formData.get('slug') ?? '').trim()
  const slug = slugSchema.safeParse(rawSlug || slugify(name.data))
  if (!slug.success) return { ok: false, message: issue(slug.error) }

  const db = createSupabaseAdminClient()

  const { data: taken } = await db
    .from('organizations')
    .select('id')
    .eq('slug', slug.data)
    .maybeSingle()
  if (taken) return { ok: false, message: 'This slug is already taken. Choose another one.' }

  const { data, error } = await db.rpc('provision_org', {
    p_name: name.data,
    p_slug: slug.data,
    p_owner: user.id,
  })

  if (error) return { ok: false, message: `Could not create organization: ${error.message}` }

  const newId = typeof data === 'string' ? data : null
  if (newId) (await cookies()).set(ORG_COOKIE, newId, cookieOptions)

  revalidatePath('/', 'layout')
  return { ok: true, message: `Created "${name.data}" and switched to it.` }
}

/** Latin-ish slug from an Arabic name falls back to a random handle, not to junk. */
function slugify(name: string): string {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return base.length >= 3 ? base.slice(0, 38) : `org-${randomBytes(4).toString('hex')}`
}

/* ── the roster ──────────────────────────────────────────────────────────── */

export async function updateOrg(formData: FormData): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return { ok: false, message: 'Session expired. Please sign in again.' }

  try {
    require_(active.role, 'org.rename')
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  const name = nameSchema.safeParse(formData.get('name'))
  if (!name.success) return { ok: false, message: issue(name.error) }

  const patch: Partial<Pick<Organization, 'name' | 'slug'>> = { name: name.data }

  const rawSlug = String(formData.get('slug') ?? '').trim()
  if (rawSlug && rawSlug !== active.org.slug) {
    const slug = slugSchema.safeParse(rawSlug)
    if (!slug.success) return { ok: false, message: issue(slug.error) }
    patch.slug = slug.data
  }

  const db = createSupabaseAdminClient()
  const { error } = await db.from('organizations').update(patch).eq('id', active.orgId)
  if (error) {
    return {
      ok: false,
      message: error.code === '23505' ? 'This slug is already taken.' : `Could not save: ${error.message}`,
    }
  }

  revalidatePath('/', 'layout')
  return { ok: true, message: 'Organization details saved.' }
}

/* ── invitations ─────────────────────────────────────────────────────────── */

/**
 * Invite someone by email.
 *
 * **No email is sent, and the UI must say so.** There is no mail transport in
 * this product — no provider, no template, no queue. What this creates is a real
 * row with a real single-use token, and the inviter passes the link on however
 * they like. Rendering "تم إرسال الدعوة" over an invitation nobody will receive
 * is the same lie as a success toast over a write that did not happen.
 */
export async function inviteMember(formData: FormData): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return { ok: false, message: 'Session expired. Please sign in again.' }

  try {
    require_(active.role, 'org.invite')
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  const email = z.string().email('Invalid email address.').safeParse(String(formData.get('email') ?? '').trim())
  if (!email.success) return { ok: false, message: issue(email.error) }

  const role = roleSchema.safeParse(formData.get('role') ?? 'member')
  if (!role.success) return { ok: false, message: 'Unknown role.' }
  if (role.data === 'owner' && active.role !== 'owner') {
    return { ok: false, message: 'Only the owner can invite another owner.' }
  }

  const db = createSupabaseAdminClient()

  /* Already inside? Then this is not an invitation, it is a no-op wearing one. */
  const { data: existingProfile } = await db
    .from('profiles')
    .select('user_id')
    .ilike('email', email.data)
    .maybeSingle()

  if (existingProfile?.user_id) {
    const { data: already } = await db
      .from('memberships')
      .select('id')
      .eq('org_id', active.orgId)
      .eq('user_id', existingProfile.user_id)
      .maybeSingle()
    if (already) return { ok: false, message: 'This person is already a member of the organization.' }
  }

  const token = randomBytes(24).toString('base64url')

  const { error } = await db.from('invitations').insert({
    org_id: active.orgId,
    email: email.data.toLowerCase(),
    role: role.data,
    token,
    invited_by: (await supabase.auth.getUser()).data.user?.id ?? null,
  })

  if (error) {
    return {
      ok: false,
      message:
        error.code === '23505'
          ? 'A pending invitation already exists for this email.'
          : `Could not create invitation: ${error.message}`,
    }
  }

  revalidatePath('/team')
  return {
    ok: true,
    // the token is the deliverable, because nothing will mail it
    message: `Invitation created. Share this link directly: /invite/${token}`,
  }
}

export async function revokeInvite(id: string): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return { ok: false, message: 'Session expired. Please sign in again.' }

  try {
    require_(active.role, 'org.invite')
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  const db = createSupabaseAdminClient()
  const { error } = await db
    .from('invitations')
    .update({ revoked_at: new Date().toISOString() })
    .eq('id', id)
    .eq('org_id', active.orgId) // scoped: an id alone must not reach another org's row

  if (error) return { ok: false, message: `Could not revoke invitation: ${error.message}` }
  revalidatePath('/team')
  return { ok: true, message: 'Invitation revoked.' }
}

/**
 * Accept an invitation as the signed-in user.
 *
 * Deliberately does NOT check that the session's email matches the invited
 * address. The token is the capability — 24 random bytes, single use, expiring —
 * and requiring an email match would break the ordinary case where somebody was
 * invited at a work address and signs in with a personal one. What it does check
 * is that the invitation is live: not accepted, not revoked, not expired.
 */
export async function acceptInvite(token: string): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, message: 'Sign in first to accept the invitation.' }

  const db = createSupabaseAdminClient()

  const { data: invite } = await db
    .from('invitations')
    .select('id, org_id, role, accepted_at, revoked_at, expires_at')
    .eq('token', token)
    .maybeSingle()

  if (!invite) return { ok: false, message: 'Invalid invitation link.' }
  if (invite.revoked_at) return { ok: false, message: 'This invitation has been revoked.' }
  if (invite.accepted_at) return { ok: false, message: 'This invitation has already been used.' }
  if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
    return { ok: false, message: 'This invitation has expired. Request a new one.' }
  }

  const { error: joinError } = await db
    .from('memberships')
    .upsert(
      { org_id: invite.org_id, user_id: user.id, role: invite.role },
      { onConflict: 'org_id,user_id', ignoreDuplicates: true },
    )

  if (joinError) return { ok: false, message: `Could not join organization: ${joinError.message}` }

  await db
    .from('invitations')
    .update({ accepted_at: new Date().toISOString(), accepted_by: user.id })
    .eq('id', invite.id)

  const cookieStore = await cookies()
  cookieStore.set(ORG_COOKIE, invite.org_id, cookieOptions)
  revalidatePath('/', 'layout')
  return { ok: true, message: 'Joined the organization.' }
}

/* ── membership changes ──────────────────────────────────────────────────── */

export async function removeMember(userId: string): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return { ok: false, message: 'Session expired. Please sign in again.' }

  try {
    require_(active.role, 'org.removeMember')
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  const db = createSupabaseAdminClient()
  const { error } = await db
    .from('memberships')
    .delete()
    .eq('org_id', active.orgId)
    .eq('user_id', userId)

  /* The database refuses to leave an org ownerless (`guard_last_owner`), and its
     message is more accurate than anything guessable here. */
  if (error) return { ok: false, message: error.message }

  revalidatePath('/team')
  return { ok: true, message: 'Member removed from the organization.' }
}

export async function changeRole(userId: string, role: MemberRole): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return { ok: false, message: 'Session expired. Please sign in again.' }

  try {
    require_(active.role, 'org.changeRole')
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  const parsed = roleSchema.safeParse(role)
  if (!parsed.success) return { ok: false, message: 'Unknown role.' }

  const db = createSupabaseAdminClient()
  const { error } = await db
    .from('memberships')
    .update({ role: parsed.data })
    .eq('org_id', active.orgId)
    .eq('user_id', userId)

  if (error) return { ok: false, message: error.message }
  revalidatePath('/team')
  return { ok: true, message: 'Role updated.' }
}
