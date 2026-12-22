import type { JSX } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { isFailure } from '@/lib/action-result'
import { isStartFenceOn } from '@/lib/env'
import type { Locale } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import { reviewsWaiting } from '@/lib/ops/review'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { platformCopy, type PlatformCopy } from '@/lib/platform/copy'
import { createSupabaseServerClient } from '@/lib/supabase/server'

import { PlatformView } from './platform-view'
import type { ReviewsShown } from './review-tool'
import { reviewViews } from './review-view'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'UwUMat9' }

/**
 * The installation's own tools (ADR-087): re-sealing stored secrets after the
 * encryption key changes, checking the server provider's credentials, erasing
 * an account, and ending the review of a handover that waits for a person.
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
  return <PlatformView copy={copy} reviews={await reviewsShown(copy.review, locale)} />
}

/** The handovers that wait for a person; `null` while no server is handed over at all (`OPS_START_FENCE`). */
async function reviewsShown(words: PlatformCopy['review'], locale: Locale): Promise<ReviewsShown | null> {
  if (!isStartFenceOn()) return null
  const reviews = await reviewsWaiting()
  return isFailure(reviews) ? { unread: words.unread } : reviewViews(words, locale, reviews)
}
