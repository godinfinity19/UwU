'use server'

import { fail, succeed, type ActionResult, type ActionState } from '@/lib/action-result'
import { rotateEncryptedColumns, type RotationReport } from '@/lib/crypto/rotate'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { createSupabaseServerClient } from '@/lib/supabase/server'

/**
 * Re-seal every stored secret under the active encryption key.
 *
 * ## Why this is gated on a platform administrator, not on a role
 *
 * The encryption key belongs to the INSTALLATION: this pass rewrites
 * `org_secrets` and `engine_connections` for every organization, not only the
 * caller's. Roles describe what a person may do inside one organization — and
 * every signup owns one, so "owner" admitted anyone with an account, who could
 * then read installation-wide counts and run a maintenance step out of its
 * runbook order (ISSUES `SEC-40`). `isPlatformAdmin` reads an allowlist of
 * user ids the operator sets as a Worker secret; unset admits nobody.
 */
export async function rotateEncryptionKeyAction(_prev: ActionState, _formData: FormData): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return fail('err.signIn')
  if (!isPlatformAdmin(user.id)) return fail('set.rotate.err.notAdmin')

  try {
    return answerFor(await rotateEncryptedColumns())
  } catch (e) {
    console.error('[rotate] failed:', e instanceof Error ? e.message : e)
    return fail('set.rotate.err.crashed')
  }
}

/** What the person who pressed the button needs to hear, and do next. */
function answerFor(report: RotationReport): ActionResult {
  if (report.failures.length > 0) {
    console.error('[rotate] failures:', report.failures)
    return fail('set.rotate.partial', { rewritten: report.rewritten, failed: report.failures.length })
  }
  if (report.rewritten === 0) {
    return succeed('set.rotate.nothing', { current: report.alreadyCurrent, key: report.activeKeyId })
  }
  /* The last step is a human one and the screen has to say so: while the
     previous key is still set, it can still open everything — the state
     rotation exists to leave. */
  const params = { rewritten: report.rewritten, scanned: report.scanned, key: report.activeKeyId }
  return succeed(report.previousKeyConfigured ? 'set.rotate.done.previous' : 'set.rotate.done', params)
}
