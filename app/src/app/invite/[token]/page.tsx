import Link from 'next/link'
import { redirect } from 'next/navigation'

import { acceptInvite } from '@/lib/org/actions'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

/**
 * Accepting an invitation.
 *
 * ## Why this route lives OUTSIDE `(dashboard)`
 *
 * The dashboard layout resolves an active org and loads a full data snapshot for
 * it. An invitee arriving here may have no membership at all — which is exactly
 * the state `getActiveOrg` throws on. Nesting this page inside that layout would
 * mean the only people who cannot use the invite link are the people it is for.
 *
 * ## Why acceptance is a POST and not a side effect of the GET
 *
 * A single-use token consumed by a GET is consumed by anything that *previews* a
 * link — a chat client's unfurler, an email scanner, a prefetch. The invitation
 * would be spent before the human ever clicked. So the page reads the invitation
 * and renders it; a form the person submits is what accepts it.
 */
export default async function InvitePage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params
  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()

  if (!user) {
    // come back here after signing in, rather than dumping them on /overview
    redirect(`/login?next=${encodeURIComponent(`/invite/${params.token}`)}`)
  }

  const db = createSupabaseAdminClient()
  const { data: invite } = await db
    .from('invitations')
    .select('id, org_id, email, role, accepted_at, revoked_at, expires_at')
    .eq('token', params.token)
    .maybeSingle()

  const { data: org } = invite
    ? await db.from('organizations').select('name, slug').eq('id', invite.org_id).maybeSingle()
    : { data: null }

  const problem = !invite
    ? 'This invitation link is invalid.'
    : invite.revoked_at
      ? 'This invitation has been revoked.'
      : invite.accepted_at
        ? 'This invitation has already been used.'
        : invite.expires_at && new Date(invite.expires_at) < new Date()
          ? 'This invitation has expired. Please ask the workspace owner for a new invite.'
          : null

  return (
    <main className="ocean-bg grid min-h-dvh place-items-center px-4">
      <div className="w-full max-w-[420px] rounded-card border border-ink-150 bg-white p-6 shadow-card">
        <h1 className="text-page font-semibold">Workspace Invitation</h1>

        {problem ? (
          <>
            <p className="mt-3 rounded-in bg-critical-wash px-3 py-2 text-body text-critical-ink">
              {problem}
            </p>
            <Link
              href="/overview"
              className="mt-4 inline-block text-body font-medium text-brand-600 underline decoration-brand-600/30 underline-offset-[3px]"
            >
              Back to Dashboard
            </Link>
          </>
        ) : (
          <>
            <p className="mt-2 text-body leading-relaxed text-ink-600">
              You have been invited to join{' '}
              <span className="font-semibold text-ink-900">{org?.name ?? 'Workspace'}</span>
              {org?.slug ? <span className="ltr-num font-mono text-mono-lg text-ink-500"> @{org.slug}</span> : null}.
            </p>

            {/*
              The invitation is honoured on the strength of the TOKEN, not of a
              matching email: 24 random bytes, single use, expiring. Requiring the
              session's address to equal the invited one would break the ordinary
              case of being invited at work and signing in personally — while
              adding no security, since anyone holding the token already has the
              capability.
            */}
            <p className="mt-3 rounded-in bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-600">
              You will join with your current account:{' '}
              <span className="ltr-num font-mono text-mono-lg text-ink-900">{user.email}</span>
              {invite && invite.email.toLowerCase() !== (user.email ?? '').toLowerCase() ? (
                <>
                  {' '}— the invitation was originally sent to{' '}
                  <span className="ltr-num font-mono text-mono-lg">{invite.email}</span>, which is fine.
                </>
              ) : null}
            </p>

            <form
              action={async () => {
                'use server'
                const res = await acceptInvite(params.token)
                if (res.ok) redirect('/overview')
                redirect(`/invite/${params.token}?e=${encodeURIComponent(res.message)}`)
              }}
              className="mt-5"
            >
              <button
                type="submit"
                className="h-[40px] w-full rounded-in bg-ink-900 text-body font-medium text-white"
              >
                Accept Invitation &amp; Join
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  )
}
