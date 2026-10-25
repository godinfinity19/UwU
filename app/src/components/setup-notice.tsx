import type { JSX } from 'react'

import { dirOf, translate } from '@/lib/i18n'
import { readLocale } from '@/lib/locale-server'

/**
 * What the dashboard shows when the deployment cannot reach its database
 * configuration, so the app never hard-crashes. A visitor reads only that the
 * dashboard is unavailable: which variables are missing is for whoever runs
 * the installation, so it goes to the server log (ADR-087). Setting up a local
 * copy is in the repository's README, not on a public screen.
 */
export async function SetupNotice(): Promise<JSX.Element> {
  const locale = await readLocale()
  console.error(
    '[setup] the database is not configured: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set when the app is built (README, "Run locally").',
  )

  return (
    <main dir={dirOf(locale)} lang={locale} className="flex min-h-dvh items-center justify-center px-4">
      <div className="card w-full max-w-md p-8 text-center">
        <h1 className="text-page font-semibold text-ink-900">{translate(locale, 'setup.title')}</h1>
        <p className="mt-3 text-body leading-relaxed text-ink-600">{translate(locale, 'setup.body')}</p>
      </div>
    </main>
  )
}
