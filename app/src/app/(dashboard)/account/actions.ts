'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { fail, saveFailed, succeed, type ActionResult } from '@/lib/action-result'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { UNIQUE_VIOLATION } from '@/lib/supabase/sqlstate'
import type { Profile } from '@/types/db'

const nameSchema = z.string().trim().min(2).max(80)
const handleSchema = z
  .string()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9_]{1,28}[a-z0-9]$/)
/* https only: the CSP admits images from any https origin (SEC-35), and a
   `javascript:`/`data:`/`http:` value is never a picture we want to render. */
const avatarSchema = z
  .string()
  .url()
  .refine((value) => /^https:\/\//i.test(value))

type Optional = { readonly ok: true; readonly value: string | null } | { readonly ok: false }

/** A field that may be left blank: blank clears it (`null`), anything else must parse. */
function optionalField(value: FormDataEntryValue | null, schema: z.ZodType<string>): Optional {
  const raw = String(value ?? '').trim()
  if (!raw) return { ok: true, value: null }
  const parsed = schema.safeParse(raw)
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false }
}

/**
 * Save the signed-in person's own identity.
 *
 * Writes to `profiles`, which since 0013 describes the PERSON rather than the
 * tenancy — `memberships` owns that now. So nothing here can change which
 * organizations you can reach, which is exactly why this form is safe to expose
 * to every role: a viewer may rename themselves.
 *
 * The user id comes from the session and is never accepted from the form. It is
 * the only reason this can use the service-role client without becoming a way to
 * rewrite somebody else's profile.
 */
export async function saveAccount(formData: FormData): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return fail('err.signIn')

  const fullName = nameSchema.safeParse(formData.get('fullName'))
  if (!fullName.success) return fail('acct.err.name')

  const handle = optionalField(formData.get('handle'), handleSchema)
  if (!handle.ok) return fail('acct.err.handle')

  const avatar = optionalField(formData.get('avatarUrl'), avatarSchema)
  if (!avatar.ok) return fail('acct.err.avatar')

  const patch: Partial<Pick<Profile, 'full_name' | 'display_name' | 'handle' | 'avatar_url'>> = {
    full_name: fullName.data,
    display_name: fullName.data,
    // clearing either is legitimate — both columns are nullable, the handle unique-when-present
    handle: handle.value,
    avatar_url: avatar.value,
  }

  const db = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — a profile is the person's, not an org's; the id is the session's own
  const { error } = await db.from('profiles').update(patch).eq('user_id', user.id)
  if (error) return error.code === UNIQUE_VIOLATION ? fail('acct.err.handleTaken') : saveFailed(error)

  revalidatePath('/', 'layout')
  return succeed('acct.saved')
}
