import type { JSX } from 'react'
import type { Metadata } from 'next'

import { getActiveOrg } from '@/lib/org/active'
import { translate } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { OrgForm } from '@/app/(dashboard)/settings/org-form'
import { PageHeader } from '@/components/shell/PageHeader'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Settings — UwUMat9' }

/**
 * Settings — the organization's own: its name, address and picture.
 *
 * Nothing here belongs to the installation. The tools that act on every
 * organization at once (re-sealing stored secrets, checking the server
 * provider) are on the platform page, for platform administrators only
 * (`app/(dashboard)/platform`, ADR-087).
 */
export default async function SettingsPage(): Promise<JSX.Element> {
  const supabase = await createSupabaseServerClient()
  const active = await getActiveOrg(supabase)
  const locale = await readLocale()

  return (
    <>
      <PageHeader title={translate(locale, 'set.title')} lede={translate(locale, 'set.lede')} />
      <OrgForm org={active.org} role={active.role} />
    </>
  )
}
