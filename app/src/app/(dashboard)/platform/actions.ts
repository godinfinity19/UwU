'use server'

import { contaboHosting } from '@/lib/contabo/adapter'
import { rotateEncryptedColumns, type RotationReport } from '@/lib/crypto/rotate'
import { contaboSettings } from '@/lib/env'
import type { HostingError } from '@/lib/hosting/port'
import type { Locale } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { platformCopy, say, sayCount, type PlatformCopy } from '@/lib/platform/copy'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { isolate } from '@/lib/text'

/**
 * What a platform tool answers with: the finished sentence, in the reader's
 * language. Not a message key, as the rest of the dashboard's actions answer
 * (ADR-057): a key is translated in the browser from the table every visitor
 * loads, and these sentences belong to the installation (ADR-087).
 */
export type PlatformAnswer = { readonly ok: boolean; readonly text: string }
export type PlatformState = PlatformAnswer | null

type Gate = { readonly copy: PlatformCopy; readonly locale: Locale; readonly refusal?: PlatformAnswer }

/**
 * Who may press these buttons: a platform administrator, never a role. Every
 * signup owns an organization, so "owner" admits anyone with an account
 * (ISSUES `SEC-40`). `isPlatformAdmin` reads the allowlist of user ids the
 * operator sets as a Worker secret; unset admits nobody. The page is a 404 to
 * everyone else, and each action refuses on its own regardless, because hiding
 * a Server Action's button hides nothing.
 */
async function gate(): Promise<Gate> {
  const locale = await readLocale()
  const copy = platformCopy(locale)
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return { copy, locale, refusal: { ok: false, text: copy.signIn } }
  if (!isPlatformAdmin(user.id)) return { copy, locale, refusal: { ok: false, text: copy.notAdmin } }
  return { copy, locale }
}

/** Re-seal every stored secret under the active encryption key. */
export async function rotateEncryptionKeyAction(_prev: PlatformState, _formData: FormData): Promise<PlatformAnswer> {
  const { copy, refusal } = await gate()
  if (refusal) return refusal

  try {
    return rotationAnswer(copy, await rotateEncryptedColumns())
  } catch (e) {
    console.error('[rotate] failed:', e instanceof Error ? e.message : e)
    return { ok: false, text: copy.rotate.crashed }
  }
}

/** What the administrator who pressed the button needs to hear, and do next. */
function rotationAnswer(copy: PlatformCopy, report: RotationReport): PlatformAnswer {
  if (report.failures.length > 0) {
    console.error('[rotate] failures:', report.failures)
    return { ok: false, text: say(copy.rotate.partial, { rewritten: report.rewritten, failed: report.failures.length }) }
  }
  if (report.rewritten === 0) {
    return { ok: true, text: say(copy.rotate.nothing, { current: report.alreadyCurrent, key: report.activeKeyId }) }
  }
  /* The last step is a person's, and the answer says so: while the previous
     key is still set, it can still open everything — the state rotation exists
     to leave. */
  const params = { rewritten: report.rewritten, scanned: report.scanned, key: report.activeKeyId }
  return { ok: true, text: say(report.previousKeyConfigured ? copy.rotate.donePrevious : copy.rotate.done, params) }
}

/**
 * Check that the server provider accepts the platform's credentials: sign in
 * and count the account's servers. Orders nothing (ADR-081).
 */
export async function checkHostingProviderAction(_prev: PlatformState, _formData: FormData): Promise<PlatformAnswer> {
  const { copy, locale, refusal } = await gate()
  if (refusal) return refusal

  const settings = contaboSettings()
  if (!settings.ok) return { ok: false, text: say(copy.hosting.missing, { names: isolate(settings.missing.join(' · ')) }) }
  const probe = await contaboHosting(settings.credentials).probe()
  return probe.ok ? { ok: true, text: sayCount(locale, copy.hosting.ok, probe.value.servers) } : hostingAnswer(copy, probe.error)
}

/**
 * What the provider's refusal means for the administrator. Its own line is
 * English inside a sentence that may be Arabic, so it is isolated
 * (`isolate()`), as the engines' are (`lib/engines/errors.ts`).
 */
function hostingAnswer(copy: PlatformCopy, error: HostingError): PlatformAnswer {
  switch (error.kind) {
    case 'unauthorized':
      return { ok: false, text: copy.hosting.unauthorized }
    case 'unreachable':
      return { ok: false, text: say(copy.hosting.unreachable, { detail: isolate(error.detail) }) }
    case 'rejected':
      return { ok: false, text: say(copy.hosting.other, { detail: isolate(error.detail || `HTTP ${error.status}`) }) }
    case 'forbidden':
    case 'malformed':
    case 'unknown':
      return { ok: false, text: say(copy.hosting.other, { detail: isolate(error.detail) }) }
  }
}
