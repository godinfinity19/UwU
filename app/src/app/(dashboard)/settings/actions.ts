'use server'

import { fail, succeed, type ActionResult, type ActionState } from '@/lib/action-result'
import { contaboHosting } from '@/lib/contabo/adapter'
import { rotateEncryptedColumns, type RotationReport } from '@/lib/crypto/rotate'
import { contaboSettings } from '@/lib/env'
import type { HostingError } from '@/lib/hosting/port'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { isolate } from '@/lib/text'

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

/**
 * Check that Contabo accepts the API credentials set as Worker secrets: sign
 * in and count the account's servers. Orders nothing (ADR-081).
 *
 * Platform administrators only, for the reason rotation is: the credentials
 * are the installation's, and the answer says how many servers the company's
 * account holds.
 */
export async function checkHostingProviderAction(_prev: ActionState, _formData: FormData): Promise<ActionResult> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return fail('err.signIn')
  if (!isPlatformAdmin(user.id)) return fail('set.hosting.err.notAdmin')

  const settings = contaboSettings()
  if (!settings.ok) return fail('set.hosting.missing', { names: isolate(settings.missing.join(' · ')) })
  const probe = await contaboHosting(settings.credentials).probe()
  return probe.ok ? succeed('set.hosting.ok', { n: probe.value.servers }) : hostingAnswer(probe.error)
}

/**
 * What Contabo's refusal means for the person who pressed the button. Contabo's
 * own line is English inside a sentence that may be Arabic, so it is isolated
 * (`isolate()`), as the engines' are (`lib/engines/errors.ts`).
 */
function hostingAnswer(error: HostingError): ActionResult {
  switch (error.kind) {
    case 'unauthorized':
      return fail('set.hosting.err.unauthorized')
    case 'unreachable':
      return fail('set.hosting.err.unreachable', { detail: isolate(error.detail) })
    case 'rejected':
      return fail('set.hosting.err.other', { detail: isolate(error.detail || `HTTP ${error.status}`) })
    case 'forbidden':
    case 'malformed':
      return fail('set.hosting.err.other', { detail: isolate(error.detail) })
  }
}
