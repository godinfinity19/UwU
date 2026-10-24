import type { JSX } from 'react'
import type { Metadata } from 'next'

import { getActiveOrg } from '@/lib/org/active'
import { translate } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import { isPlatformAdmin } from '@/lib/platform/admins'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { OrgForm } from '@/app/(dashboard)/settings/org-form'
import { PageHeader } from '@/components/shell/PageHeader'

import { HostingProviderCard } from './hosting-provider'
import { KeyRotationCard } from './key-rotation'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Settings — UwUMat9' }

/**
 * Settings — the workspace (name, slug, image) and its security.
 *
 * Two cards belong to the installation, not to the organization: key rotation
 * rewrites secrets for every organization, and the hosting provider's
 * credentials are the company's (ADR-081). Both are rendered for platform
 * administrators only (`SEC-40`) — and each action refuses everyone else on
 * its own, because hiding a Server Action's button hides nothing.
 */
export default async function SettingsPage(): Promise<JSX.Element> {
  const supabase = await createSupabaseServerClient()
  const active = await getActiveOrg(supabase)
  const locale = await readLocale()

  return (
    <>
      <PageHeader title={translate(locale, 'set.title')} lede={translate(locale, 'set.lede')} />
      <OrgForm org={active.org} role={active.role} />
      {isPlatformAdmin(active.userId) ? (
        <>
          <KeyRotationCard />
          <HostingProviderCard />
        </>
      ) : null}
    </>
  )
}
