'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'

import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import type { Profile } from '@/types/db'

export type ActionResult = { ok: boolean; message: string }

const issue = (e: z.ZodError): string => e.issues[0]?.message ?? 'Invalid value.'

const handleSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9_]{1,28}[a-z0-9]$/,
    'Handle may only contain lowercase letters, numbers, and underscores (3 to 30 characters).',
  )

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
  if (!user) return { ok: false, message: 'Session expired. Please sign in again.' }

  const fullName = z
    .string()
    .trim()
    .min(2, 'Name is too short.')
    .max(80, 'Name is too long.')
    .safeParse(formData.get('fullName'))
  if (!fullName.success) return { ok: false, message: issue(fullName.error) }

  const patch: Partial<Pick<Profile, 'full_name' | 'display_name' | 'handle' | 'avatar_url'>> = {
    full_name: fullName.data,
    display_name: fullName.data,
  }

  const rawHandle = String(formData.get('handle') ?? '').trim()
  if (rawHandle) {
    const handle = handleSchema.safeParse(rawHandle)
    if (!handle.success) return { ok: false, message: issue(handle.error) }
    patch.handle = handle.data
  } else {
    // clearing it is legitimate — the column is nullable and unique-when-present
    patch.handle = null
  }

  const rawAvatar = String(formData.get('avatarUrl') ?? '').trim()
  if (rawAvatar) {
    // https only: the CSP admits images from any https origin (SEC-35), and a
    // `javascript:`/`data:`/`http:` value is never a picture we want to render.
    const url = z
      .string()
      .url('Invalid avatar URL.')
      .refine((value) => /^https:\/\//i.test(value), 'Use an https:// image address.')
      .safeParse(rawAvatar)
    if (!url.success) return { ok: false, message: issue(url.error) }
    patch.avatar_url = url.data
  } else {
    patch.avatar_url = null
  }

  const db = createSupabaseAdminClient()
  const { error } = await db.from('profiles').update(patch).eq('user_id', user.id)

  if (error) {
    return {
      ok: false,
      message:
        error.code === '23505'
          ? 'This handle is already taken. Please choose another.'
          : `Could not save profile: ${error.message}`,
    }
  }

  revalidatePath('/', 'layout')
  return { ok: true, message: 'Profile saved.' }
}
