import type { JSX } from 'react'
import type { Metadata } from 'next'

import { getActiveOrg } from '@/lib/org/active'
import { translate } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { OrgForm } from '@/app/(dashboard)/settings/org-form'
import { PageHeader } from '@/components/shell/PageHeader'

import { KeyRotationCard } from './key-rotation'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Settings — UwUMat9' }

/**
 * Settings — the workspace (name, slug, image) and its security.
 *
 * Rotation rewrites secrets for the whole installation, so the card is not
 * rendered for anyone but the owner — and the action refuses again on its own,
 * because hiding a Server Action's button hides nothing.
 */
export default async function SettingsPage(): Promise<JSX.Element> {
  const supabase = await createSupabaseServerClient()
  const active = await getActiveOrg(supabase)
  const locale = await readLocale()

  return (
    <>
      <PageHeader title={translate(locale, 'set.title')} lede={translate(locale, 'set.lede')} />
      <OrgForm org={active.org} role={active.role} />
      {active.role === 'owner' && <KeyRotationCard />}
    </>
  )
}
