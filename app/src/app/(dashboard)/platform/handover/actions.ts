'use server'

import { settingValues } from '@/lib/env'
import { readLocale } from '@/lib/locale-server'
import { getActiveOrg } from '@/lib/org/active'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { platformCopy, say, type PlatformCopy } from '@/lib/platform/copy'
import { createSupabaseServerClient } from '@/lib/supabase/server'

import type { PlatformAnswer } from '../actions'
import { HANDED_NAMES } from './allowlist'
import { pinnedLock } from './lock'
import { sealSettings } from './seal'
import { isFreshSignIn } from './session'
import { keepOnce } from './store'

/** `done`: it has happened, now or before, so there is nothing left to press. */
export type HandoverAnswer = PlatformAnswer & { readonly done: boolean }

type Words = PlatformCopy['handover']

/**
 * Seal the site's own settings for the new server and write them down once (the hand-over, used once and then removed).
 * A platform administrator alone, in a session that signed in within ten minutes. What is logged says that it happened
 * or why not; no name and no value goes to the log, the screen or the error tracker, so nothing is thrown past here.
 */
export async function handOverSettingsAction(_prev: HandoverAnswer | null, _formData: FormData): Promise<HandoverAnswer> {
  const copy = platformCopy(await readLocale())
  try {
    return await handOver(copy)
  } catch {
    console.warn('[handover] stopped on an error')
    return { ok: false, done: false, text: copy.handover.failed }
  }
}

async function handOver(copy: PlatformCopy): Promise<HandoverAnswer> {
  const words = copy.handover
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) return refused(copy.signIn, 'signed-out')
  if (!isPlatformAdmin(user.id)) return refused(copy.notAdmin, 'not-an-administrator')

  const verified = await supabase.auth.getClaims()
  if (!isFreshSignIn(verified.data?.claims, { userId: user.id, now: Date.now() })) return refused(words.stale, 'sign-in-not-fresh')

  const sealed = await sealSettings({ lock: await pinnedLock(), names: HANDED_NAMES, values: settingValues(HANDED_NAMES), at: new Date() })
  if (!sealed.ok) return refused(sealed.why === 'no-vault-key' ? words.noVaultKey : words.tooLong, sealed.why)

  const { orgId } = await getActiveOrg(supabase)
  return keptAnswer(words, await keepOnce({ orgId, text: sealed.text, by: user.id }), sealed)
}

function keptAnswer(words: Words, kept: Awaited<ReturnType<typeof keepOnce>>, counts: { handed: number; known: number }): HandoverAnswer {
  if (kept === 'already') return { ...refused(words.already, 'already-done'), done: true }
  if (kept === 'failed') return refused(words.failed, 'not-written')
  console.warn(`[handover] sealed and written: ${counts.handed} of ${counts.known}`)
  return { ok: true, done: true, text: say(words.done, { handed: counts.handed, known: counts.known }) }
}

/** `why` is a word of our own, for the log. */
function refused(text: string, why: string): HandoverAnswer {
  console.warn(`[handover] refused: ${why}`)
  return { ok: false, done: false, text }
}
