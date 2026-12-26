import type { Metadata } from 'next'
import { redirect } from 'next/navigation'

import { translate } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { AccountForm } from '@/app/(dashboard)/account/account-form'
import { PasswordLink, SignOutButton } from '@/app/(dashboard)/account/sign-in-controls'
import { PageHeader } from '@/components/shell/PageHeader'
import { Callout } from '@/components/ui/Callout'
import { Card } from '@/components/ui/Card'

export const dynamic = 'force-dynamic'
export const metadata: Metadata = { title: 'Account — UwUMat9' }

/**
 * Account — the PERSON: a name, a handle, an image. It follows you into every
 * workspace; the workspace itself (name, slug, members) lives under Settings
 * and Team, because the same person can be an owner in one and a viewer in
 * the next.
 */
export default async function AccountPage() {
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) redirect('/login')

  const { data: profile, error } = await supabase
    .from('profiles')
    .select('display_name, full_name, handle, email, avatar_url')
    .eq('user_id', user.id)
    .maybeSingle()

  const locale = await readLocale()
  const header = <PageHeader title={translate(locale, 'acct.title')} lede={translate(locale, 'acct.lede')} />

  // no form over a profile that was not read: its empty fields, saved, would clear the ones it holds
  if (error) {
    console.warn('[account] the profile could not be read:', error.message)
    return (
      <>
        {header}
        <Callout tone="warn" icon="alert">
          {translate(locale, 'acct.unread')}
        </Callout>
        <Card className="mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PasswordLink />
            <SignOutButton />
          </div>
        </Card>
      </>
    )
  }

  return (
    <>
      {header}
      <AccountForm
        fullName={profile?.full_name ?? profile?.display_name ?? ''}
        handle={profile?.handle ?? ''}
        avatarUrl={profile?.avatar_url ?? ''}
        email={profile?.email ?? user.email ?? ''}
        userId={user.id}
      />
    </>
  )
}
