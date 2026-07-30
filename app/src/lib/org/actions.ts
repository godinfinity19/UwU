'use server'

import { randomBytes } from 'node:crypto'

import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { ORG_COOKIE, getActiveOrg, listMemberships, require_, type MemberRole } from '@/lib/org/active'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'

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
const issue = (e: z.ZodError): string => e.issues[0]?.message ?? 'قيمة غير صالحة.'

const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, 'المعرّف يقبل الحروف اللاتينية الصغيرة والأرقام والشرطة فقط، من ٣ إلى ٤٠ خانة.')

const nameSchema = z.string().trim().min(2, 'الاسم قصير جدًا.').max(80, 'الاسم طويل جدًا.')

const roleSchema = z.enum(['owner', 'admin', 'member', 'viewer'])

/* The org cookie must carry the SAME Domain as the session cookie, or the
   selection is lost on the apex → dashboard hop while the session survives —
   which reads as "the switcher randomly resets" rather than as a cookie bug. */
const cookieOptions = {
  domain: process.env.COOKIE_DOMAIN?.trim() || undefined,
  sameSite: 'lax' as const,
  secure: process.env.NODE_ENV === 'production',
  path: '/',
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
  const supabase = createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, message: 'انتهت الجلسة. سجّل الدخول من جديد.' }

  const orgs = await listMemberships(user.id)
  if (!orgs.some((o) => o.id === orgId)) {
    return { ok: false, message: 'لست عضوًا في هذه المؤسسة.' }
  }

  cookies().set(ORG_COOKIE, orgId, cookieOptions)
  revalidatePath('/', 'layout')
  return { ok: true, message: 'تم التبديل.' }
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
  const supabase = createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, message: 'انتهت الجلسة. سجّل الدخول من جديد.' }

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
  if (taken) return { ok: false, message: 'هذا المعرّف مستخدم بالفعل. اختر معرّفًا آخر.' }

  const { data, error } = await db.rpc('provision_org', {
    p_name: name.data,
    p_slug: slug.data,
    p_owner: user.id,
  })

  if (error) return { ok: false, message: `تعذّر إنشاء المؤسسة: ${error.message}` }

  const newId = typeof data === 'string' ? data : null
  if (newId) cookies().set(ORG_COOKIE, newId, cookieOptions)

  revalidatePath('/', 'layout')
  return { ok: true, message: `تم إنشاء «${name.data}» والانتقال إليها.` }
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
  const supabase = createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return { ok: false, message: 'انتهت الجلسة. سجّل الدخول من جديد.' }

  try {
    require_(active.role, 'org.rename')
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  const name = nameSchema.safeParse(formData.get('name'))
  if (!name.success) return { ok: false, message: issue(name.error) }

  const patch: Record<string, string> = { name: name.data }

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
      message: error.code === '23505' ? 'هذا المعرّف مستخدم بالفعل.' : `تعذّر الحفظ: ${error.message}`,
    }
  }

  revalidatePath('/', 'layout')
  return { ok: true, message: 'تم حفظ بيانات المؤسسة.' }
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
  const supabase = createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return { ok: false, message: 'انتهت الجلسة. سجّل الدخول من جديد.' }

  try {
    require_(active.role, 'org.invite')
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  const email = z.string().email('بريد إلكتروني غير صالح.').safeParse(String(formData.get('email') ?? '').trim())
  if (!email.success) return { ok: false, message: issue(email.error) }

  const role = roleSchema.safeParse(formData.get('role') ?? 'member')
  if (!role.success) return { ok: false, message: 'دور غير معروف.' }
  if (role.data === 'owner' && active.role !== 'owner') {
    return { ok: false, message: 'المالك وحده يستطيع دعوة مالك آخر.' }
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
    if (already) return { ok: false, message: 'هذا الشخص عضو في المؤسسة بالفعل.' }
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
          ? 'توجد دعوة معلّقة لهذا البريد بالفعل.'
          : `تعذّر إنشاء الدعوة: ${error.message}`,
    }
  }

  revalidatePath('/team')
  return {
    ok: true,
    // the token is the deliverable, because nothing will mail it
    message: `أُنشئت الدعوة. أرسل هذا الرابط بنفسك: /invite/${token}`,
  }
}

export async function revokeInvite(id: string): Promise<ActionResult> {
  const supabase = createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return { ok: false, message: 'انتهت الجلسة. سجّل الدخول من جديد.' }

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

  if (error) return { ok: false, message: `تعذّر الإلغاء: ${error.message}` }
  revalidatePath('/team')
  return { ok: true, message: 'أُلغيت الدعوة.' }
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
  const supabase = createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { ok: false, message: 'سجّل الدخول أولًا لقبول الدعوة.' }

  const db = createSupabaseAdminClient()

  const { data: invite } = await db
    .from('invitations')
    .select('id, org_id, role, accepted_at, revoked_at, expires_at')
    .eq('token', token)
    .maybeSingle()

  if (!invite) return { ok: false, message: 'رابط الدعوة غير صالح.' }
  if (invite.revoked_at) return { ok: false, message: 'أُلغيت هذه الدعوة.' }
  if (invite.accepted_at) return { ok: false, message: 'استُخدمت هذه الدعوة من قبل.' }
  if (invite.expires_at && new Date(invite.expires_at) < new Date()) {
    return { ok: false, message: 'انتهت صلاحية الدعوة. اطلب دعوة جديدة.' }
  }

  const { error: joinError } = await db
    .from('memberships')
    .upsert(
      { org_id: invite.org_id, user_id: user.id, role: invite.role },
      { onConflict: 'org_id,user_id', ignoreDuplicates: true },
    )

  if (joinError) return { ok: false, message: `تعذّر الانضمام: ${joinError.message}` }

  await db
    .from('invitations')
    .update({ accepted_at: new Date().toISOString(), accepted_by: user.id })
    .eq('id', invite.id)

  cookies().set(ORG_COOKIE, invite.org_id, cookieOptions)
  revalidatePath('/', 'layout')
  return { ok: true, message: 'انضممت إلى المؤسسة.' }
}

/* ── membership changes ──────────────────────────────────────────────────── */

export async function removeMember(userId: string): Promise<ActionResult> {
  const supabase = createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return { ok: false, message: 'انتهت الجلسة. سجّل الدخول من جديد.' }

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
  return { ok: true, message: 'أُزيل العضو من المؤسسة.' }
}

export async function changeRole(userId: string, role: MemberRole): Promise<ActionResult> {
  const supabase = createSupabaseServerClient()
  const active = await getActiveOrg(supabase).catch(() => null)
  if (!active) return { ok: false, message: 'انتهت الجلسة. سجّل الدخول من جديد.' }

  try {
    require_(active.role, 'org.changeRole')
  } catch (e) {
    return { ok: false, message: (e as Error).message }
  }

  const parsed = roleSchema.safeParse(role)
  if (!parsed.success) return { ok: false, message: 'دور غير معروف.' }

  const db = createSupabaseAdminClient()
  const { error } = await db
    .from('memberships')
    .update({ role: parsed.data })
    .eq('org_id', active.orgId)
    .eq('user_id', userId)

  if (error) return { ok: false, message: error.message }
  revalidatePath('/team')
  return { ok: true, message: 'تم تحديث الدور.' }
}
