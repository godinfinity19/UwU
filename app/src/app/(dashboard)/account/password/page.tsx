import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { translate } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { PageHeader } from '@/components/shell/PageHeader'

import { PasswordForm } from './password-form'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Password — UwUMat9' }

/**
 * Change password — where a reset e-mail lands (`/auth/callback?next=/account/password`)
 * and where the account page's "Change password" goes.
 */
export default async function PasswordPage() {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect(`/login?next=${encodeURIComponent('/account/password')}`)

  const locale = await readLocale()
  return (
    <>
      <PageHeader title={translate(locale, 'pw.title')} lede={translate(locale, 'pw.lede')} />
      <PasswordForm email={user.email ?? ''} />
    </>
  )
}
