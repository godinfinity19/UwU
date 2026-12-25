import type { JSX } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { isFailure, type Failure } from '@/lib/action-result'
import { isStartFenceOn, isVaultDoorOpen } from '@/lib/env'
import type { Locale } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import { reviewsWaiting } from '@/lib/ops/review'
import { stopsWaiting } from '@/lib/ops/stops'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { platformCopy, type PlatformCopy } from '@/lib/platform/copy'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { VAULT_FUNCTIONS } from '@/lib/vault-functions/functions'
import { waitingCalls } from '@/lib/vault-functions/operator'

import { PlatformView, type VaultShown } from './platform-view'
import { reviewViews } from './review-view'
import { stopViews } from './stop-view'
import { waitingViews } from './vault-view'
import type { Shown } from './waiting-card'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'UwUMat9' }

/**
 * The installation's own tools (ADR-087): re-sealing stored secrets after the
 * encryption key changes, checking the server provider's credentials, erasing
 * an account, and a person's word on the servers whose handover waits for one.
 * They act on every organization at once, so they are not an organization's
 * settings; a platform administrator reaches them here, and to anyone else
 * the page does not exist. The layout has already sent a signed-out visitor
 * to the sign-in page. The title says nothing about the page, so a tab or a
 * history entry does not either.
 */
export default async function PlatformPage(): Promise<JSX.Element> {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user || !isPlatformAdmin(user.id)) notFound()

  const locale = await readLocale()
  const copy = platformCopy(locale)
  const [reviews, stops, vault] = await Promise.all([
    waitingServers(reviewsWaiting, (found) => reviewViews(copy, locale, found), copy.review.unread),
    waitingServers(stopsWaiting, (found) => stopViews(copy, locale, found), copy.stops.unread),
    vaultShown(copy, locale),
  ])
  return <PlatformView copy={copy} reviews={reviews} stops={stops} vault={vault} />
}

/** The Vault cards, only where the door is open: their tables are not there before (migration 0055). */
async function vaultShown(copy: PlatformCopy, locale: Locale): Promise<VaultShown | null> {
  if (!isVaultDoorOpen()) return null
  const found = await waitingCalls()
  return {
    waiting: found === null ? { unread: copy.vault.waiting.unread } : waitingViews(copy.vault, locale, found),
    functions: [...new Set(VAULT_FUNCTIONS.filter((one) => !one.disabled).map((one) => one.id))],
  }
}

/** The servers of one card, in words; `null` while no server is handed over at all (`OPS_START_FENCE`). */
async function waitingServers<Found, View>(
  read: () => Promise<readonly Found[] | Failure>,
  inWords: (found: readonly Found[]) => readonly View[],
  unread: string,
): Promise<Shown<View> | null> {
  if (!isStartFenceOn()) return null
  const found = await read()
  return isFailure(found) ? { unread } : inWords(found)
}
