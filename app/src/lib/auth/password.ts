import { z } from 'zod'

import { fail, type ActionResult } from '@/lib/action-result'
import type { MessageKey } from '@/lib/messages'
import { isolate, oneLine } from '@/lib/text'

/**
 * The password rules, in one place for the sign-up form, its server action and
 * the change-password page.
 *
 * The ceiling is not a policy: Supabase Auth hashes with bcrypt, which reads
 * only the first 72 bytes, and refuses anything longer — so a longer
 * "password" would be silently truncated or rejected. Saying so up front is
 * kinder than either.
 */
export const PASSWORD_MIN_LENGTH = 8
export const PASSWORD_MAX_LENGTH = 72

/** A password the platform will store: inside the length bcrypt can hash. */
export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH)

export type NewPassword = { readonly ok: true; readonly password: string } | { readonly ok: false; readonly refusal: ActionResult }

/** The new password a form asked for, or why it cannot be used — decided before anything reaches Supabase. */
export function readNewPassword(password: FormDataEntryValue | null, confirm: FormDataEntryValue | null): NewPassword {
  const parsed = passwordSchema.safeParse(password)
  if (!parsed.success) {
    return { ok: false, refusal: fail('pw.err.length', { min: PASSWORD_MIN_LENGTH, max: PASSWORD_MAX_LENGTH }) }
  }
  if (confirm !== parsed.data) return { ok: false, refusal: fail('pw.err.mismatch') }
  return { ok: true, password: parsed.data }
}

/** Supabase Auth's own refusals, by the code it sends — never by its wording. */
const AUTH_REFUSALS: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  ['same_password', 'pw.err.same'],
  ['weak_password', 'pw.err.weak'],
  ['reauthentication_needed', 'pw.err.reauth'],
  ['reauthentication_not_valid', 'pw.err.reauth'],
])

/** What to tell the person when Supabase refused the new password. */
export function passwordRefusal(error: { readonly code?: string; readonly message: string }): ActionResult {
  const known = error.code ? AUTH_REFUSALS.get(error.code) : undefined
  return known ? fail(known) : fail('pw.err.failed', { detail: isolate(oneLine(error.message)) })
}
