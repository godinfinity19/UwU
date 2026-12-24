'use server'

import { z } from 'zod'

import { contaboHosting } from '@/lib/contabo/adapter'
import { rotateEncryptedColumns, type RotationReport } from '@/lib/crypto/rotate'
import { contaboSettings } from '@/lib/env'
import type { HostingError } from '@/lib/hosting/port'
import type { Locale } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import { reportServerTrouble } from '@/lib/observability/server'
import { endReview, STARTS_MAX } from '@/lib/ops/review'
import { tellStop, type StopWord } from '@/lib/ops/stops'
import { eraseAccount, planErasure, type Erasure } from '@/lib/org/erasure'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { platformCopy, say, sayCount, type PlatformCopy } from '@/lib/platform/copy'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { isolate } from '@/lib/text'

import { planView, type ErasurePlanView } from './erasure-plan'

/**
 * What a platform tool answers with: the finished sentence, in the reader's
 * language. Not a message key, as the rest of the dashboard's actions answer
 * (ADR-057): a key is translated in the browser from the table every visitor
 * loads, and these sentences belong to the installation (ADR-087).
 */
export type PlatformAnswer = { readonly ok: boolean; readonly text: string }
export type PlatformState = PlatformAnswer | null

/** What reading an account's erasure answers: a sentence, or the plan to confirm. */
export type ErasurePlanAnswer =
  | { readonly kind: 'said'; readonly answer: PlatformAnswer }
  | { readonly kind: 'plan'; readonly view: ErasurePlanView }
export type ErasurePlanState = ErasurePlanAnswer | null

type Gate = { readonly copy: PlatformCopy; readonly locale: Locale } & (
  | { readonly refusal: PlatformAnswer }
  | { readonly refusal?: undefined; readonly admin: string }
)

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
  return { copy, locale, admin: user.id }
}

/** Re-seal every stored secret under the active encryption key. */
export async function rotateEncryptionKeyAction(_prev: PlatformState, _formData: FormData): Promise<PlatformAnswer> {
  const { copy, refusal } = await gate()
  if (refusal) return refusal

  try {
    return rotationAnswer(copy, await rotateEncryptedColumns())
  } catch (e) {
    reportServerTrouble('keys.rotation', '[rotate] the pass broke on its way; run again, it goes on from what is left', 'error', { why: 'thrown' }, { cause: e })
    return { ok: false, text: copy.rotate.crashed }
  }
}

/** What the administrator who pressed the button needs to hear, and do next. */
function rotationAnswer(copy: PlatformCopy, report: RotationReport): PlatformAnswer {
  if (report.failures.length > 0) {
    console.warn('[rotate] failures:', report.failures)
    const tables = [...new Set(report.failures.map((failure) => failure.table))].join(', ')
    reportServerTrouble('keys.rotation', `[rotate] ${report.failures.length} could not be sealed again, in ${tables}`, 'error', { why: 'partial' })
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

/**
 * Read what erasing an account would do (PRD-61): what becomes of each of its organizations and what each still holds
 * outside the database. Erases nothing; the words are the account's address or its id.
 */
export async function planAccountErasureAction(_prev: ErasurePlanState, formData: FormData): Promise<ErasurePlanAnswer> {
  const gated = await gate()
  if (gated.refusal) return { kind: 'said', answer: gated.refusal }
  const words = gated.copy.erasure

  const who = formData.get('who')
  if (typeof who !== 'string' || who.trim() === '') return said(words.empty)
  const plan = await planErasure(who.trim())
  if ('unplanned' in plan) return said(words.unplanned[plan.unplanned])
  return { kind: 'plan', view: planView(words, plan, gated.admin, crypto.randomUUID()) }
}

function said(text: string): ErasurePlanAnswer {
  return { kind: 'said', answer: { ok: false, text } }
}

/**
 * Erase an account as the plan the administrator confirmed says (ADR-196): the confirmation carries the plan's account
 * and the organizations it erases, and the erasure reads the plan again and stops when it is another. Never the
 * administrator's own account: the page would lose the one person who can finish it.
 */
export async function eraseAccountAction(_prev: PlatformState, formData: FormData): Promise<PlatformAnswer> {
  const gated = await gate()
  if (gated.refusal) return gated.refusal
  const words = gated.copy.erasure

  const account = formData.get('account')
  const erase = formData.getAll('erase')
  if (typeof account !== 'string' || !erase.every((id): id is string => typeof id === 'string')) return { ok: false, text: words.unreadable }
  if (account.trim().toLowerCase() === gated.admin.toLowerCase()) return { ok: false, text: words.verdict.own }
  return erasureAnswer(words, await eraseAccount({ account, erase, by: gated.admin }))
}

/** What the erasure did, what stopped it or where it failed, and the run's job, which its log lines carry. */
function erasureAnswer(words: PlatformCopy['erasure'], erasure: Erasure): PlatformAnswer {
  const job = say(words.job, { job: isolate(erasure.job) })
  switch (erasure.kind) {
    case 'erased':
      return { ok: true, text: `${say(words.erased, { erased: erasure.erased, left: erasure.left })} ${job}` }
    case 'stopped':
      return { ok: false, text: `${words.stopped[erasure.why]} ${job}` }
    case 'failed':
      return { ok: false, text: `${say(words.failed, { step: words.steps[erasure.step] })} ${job}` }
  }
}

/** What every form about a waiting server sends back: the server as the administrator was shown it. */
const shownServer = {
  serverId: z.guid(),
  orgId: z.guid(),
  revision: z.string().regex(/^\d{1,15}$/).transform(Number),
}
const serverIn = (form: FormData): Record<keyof typeof shownServer, unknown> => ({
  serverId: form.get('server'),
  orgId: form.get('org'),
  revision: form.get('revision'),
})

const ReviewedForm = z.object({ ...shownServer, starts: z.array(z.guid()).max(STARTS_MAX) })

/**
 * End the review of a drain (ADR-201): the administrator looked at the posts nobody knows the end of, and the handover
 * goes on. The form carries the review as it was shown, so a word about one that moved on ends nothing; who says it is
 * the session's, never the form's.
 */
export async function endReviewAction(_prev: PlatformState, formData: FormData): Promise<PlatformAnswer> {
  const gated = await gate()
  if (gated.refusal) return gated.refusal
  const { waiting, review: words } = gated.copy

  const shown = ReviewedForm.safeParse({ ...serverIn(formData), starts: formData.getAll('start') })
  if (!shown.success) return { ok: false, text: waiting.unreadable }
  const end = await endReview({ ...shown.data, by: gated.admin })
  if (end === null) return { ok: false, text: waiting.failed }
  return end === 'written' ? { ok: true, text: words.done } : { ok: false, text: words.moved }
}

const StopForm = z.discriminatedUnion('step', [
  z.object({ ...shownServer, step: z.enum(['rebuilding', 'verifying']) }),
  z.object({ ...shownServer, step: z.literal('reinstall'), found: z.enum(['taken', 'not-taken']) }),
])

/**
 * Say what the administrator found of a server whose return stopped (ADR-221): a failed step goes on, and of a
 * reinstall nobody answered for the button pressed says whether the provider took it. As with a review, the form
 * carries the server as it was shown, and the name is the session's.
 */
export async function tellStopAction(_prev: PlatformState, formData: FormData): Promise<PlatformAnswer> {
  const gated = await gate()
  if (gated.refusal) return gated.refusal
  const { waiting, stops: words } = gated.copy

  const sent = StopForm.safeParse({ ...serverIn(formData), step: formData.get('step'), found: formData.get('found') })
  if (!sent.success) return { ok: false, text: waiting.unreadable }
  const word = stopWord(sent.data, gated.admin)
  const heard = await tellStop(word)
  if (heard === null) return { ok: false, text: waiting.failed }
  if (heard === 'late') return { ok: false, text: words.late }
  return { ok: true, text: word.step !== 'reinstall' ? words.heard.step : word.taken ? words.heard.taken : words.heard.notTaken }
}

function stopWord(sent: z.infer<typeof StopForm>, by: string): StopWord {
  const { serverId, orgId, revision } = sent
  const server = { serverId, orgId, revision, by }
  return sent.step === 'reinstall' ? { ...server, step: sent.step, taken: sent.found === 'taken' } : { ...server, step: sent.step }
}
