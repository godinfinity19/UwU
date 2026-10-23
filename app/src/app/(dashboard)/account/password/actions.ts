'use server'

import { fail, succeed, type ActionResult, type ActionState } from '@/lib/action-result'
import { passwordRefusal, readNewPassword } from '@/lib/auth/password'
import { createSupabaseServerClient } from '@/lib/supabase/server'

/**
 * Set the signed-in person's password — the last step of a reset e-mail, and
 * the way anyone changes theirs (ISSUES `BUG-9`: until this existed, a reset
 * signed you in and left you with no field to type a new password into).
 *
 * It runs with the person's own session (`updateUser` on the server client),
 * never the service role: the session is the authority, and Supabase applies
 * its own rules — including "secure password change", which can demand a
 * recent sign-in.
 */
export async function setPassword(_prev: ActionState, formData: FormData): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return fail('err.signIn')

  const next = readNewPassword(formData.get('password'), formData.get('confirm'))
  if (!next.ok) return next.refusal

  const { error } = await supabase.auth.updateUser({ password: next.password })
  return error ? passwordRefusal(error) : succeed('pw.saved')
}
