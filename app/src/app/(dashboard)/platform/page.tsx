import type { JSX } from 'react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'

import { readLocale } from '@/lib/locale-server'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { platformCopy } from '@/lib/platform/copy'
import { createSupabaseServerClient } from '@/lib/supabase/server'

import { PlatformView } from './platform-view'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'UwUMat9' }

/**
 * The installation's own tools (ADR-087): re-sealing stored secrets after the
 * encryption key changes, and checking the server provider's credentials.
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

  return <PlatformView copy={platformCopy(await readLocale())} />
}
