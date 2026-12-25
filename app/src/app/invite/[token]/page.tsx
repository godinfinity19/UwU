import Link from 'next/link'
import { redirect } from 'next/navigation'

import { translatorFor } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'
import type { MessageKey } from '@/lib/messages'
import { acceptInvite } from '@/lib/org/actions'
import { INVITATION_PROBLEMS, checkInvitation } from '@/lib/org/invitations'
import { asRole } from '@/lib/org/types'
import { createSupabaseAdminClient } from '@/lib/supabase/admin'
import { createSupabaseServerClient } from '@/lib/supabase/server'
import { dashboardUrl } from '@/lib/urls'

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
 * link — a chat client's unfurler, an email scanner, a prefetch. The page reads
 * the invitation and renders it; the form the person submits accepts it.
 */

/** The answers `acceptInvite` can give that this page shows after a redirect; anything else in `?e=` is ignored. */
const SHOWN_ERRORS = [
  ...INVITATION_PROBLEMS,
  'team.err.lastOwner',
  'err.signIn',
  'err.unexpected',
] as const satisfies readonly MessageKey[]
type ShownError = (typeof SHOWN_ERRORS)[number]

function shownError(value: string | undefined): ShownError | null {
  return SHOWN_ERRORS.find((key) => key === value) ?? null
}

/** The dashboard, named with its host: an invitation opens on either host, and the apex has no overview (ISSUES `BUG-99`). */
const overviewHref = (): string => `${dashboardUrl()}/overview`

export default async function InvitePage(props: { params: Promise<{ token: string }>; searchParams: Promise<{ e?: string }> }) {
  const [params, searchParams] = await Promise.all([props.params, props.searchParams])
  const t = translatorFor(await readLocale())

  const supabase = await createSupabaseServerClient()
  const {
    data: { user },
  } = await supabase.auth.getUser()
  if (!user) {
    // come back here after signing in, rather than landing on /overview
    redirect(`/login?next=${encodeURIComponent(`/invite/${params.token}`)}`)
  }

  const check = await checkInvitation(params.token)
  const invite = check.ok ? check.invite : null

  const db = createSupabaseAdminClient()
  // nosemgrep: no-admin-client-query-without-org-filter — the org a live invitation names, by its own id; the invitee is not a member yet
  const { data: org, error: orgError } = invite ? await db.from('organizations').select('name, slug').eq('id', invite.org_id).maybeSingle() : { data: null, error: null }
  // nobody is asked to join a workspace that could not be named
  if (orgError) console.warn(`[invite] reading the organisation failed: ${orgError.code ?? ''} ${orgError.message}`)
  const problem = shownError(searchParams.e) ?? (check.ok ? (orgError ? ('invite.err.unread' as const) : null) : check.problem)
  const invitedElsewhere = invite && invite.email.toLowerCase() !== (user.email ?? '').toLowerCase()

  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <div className="sheet w-full max-w-[440px] rounded-card p-6">
        <h1 className="text-page font-semibold text-ink-900">{t('invite.title')}</h1>

        {problem || !invite ? (
          <>
            <p role="alert" className="mt-3 rounded-in border border-critical-line bg-critical-wash/70 px-3 py-2 text-body text-critical-ink">
              {t(problem ?? 'invite.err.invalid')}
            </p>
            <Link
              href={overviewHref()}
              className="mt-4 inline-block text-body font-medium text-brand-600 underline decoration-brand-600/30 underline-offset-[3px]"
            >
              {t('invite.back')}
            </Link>
          </>
        ) : (
          <>
            <p className="mt-2 text-body leading-relaxed text-ink-600">
              {t('invite.body', { org: org?.name ?? 'UwUMat9' })}
              {org?.slug ? <span className="ltr-num font-mono text-mono-lg text-ink-600"> @{org.slug}</span> : null}
            </p>
            <p className="mt-1 text-body text-ink-600">{t('invite.roleIs', { role: t(`role.${asRole(invite.role)}`) })}</p>

            <p className="mt-3 rounded-in bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-600">
              <bdi>{t('invite.as', { email: user.email ?? '' })}</bdi>
              {invitedElsewhere ? (
                <>
                  {' '}
                  <bdi>{t('invite.sentTo', { email: invite.email })}</bdi>
                </>
              ) : null}
            </p>

            <form
              action={async () => {
                'use server'
                const res = await acceptInvite(params.token)
                if (res.ok) redirect(overviewHref())
                redirect(`/invite/${encodeURIComponent(params.token)}?e=${encodeURIComponent(shownError(res.key) ?? 'err.unexpected')}`)
              }}
              className="mt-5"
            >
              <button
                type="submit"
                className="h-[40px] w-full brand-fill rounded-full text-body font-medium transition-transform duration-150 ease-brand active:scale-[0.97]"
              >
                {t('invite.accept')}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  )
}
