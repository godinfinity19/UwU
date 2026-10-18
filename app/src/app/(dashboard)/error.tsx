/**
 * The dashboard's error boundary.
 *
 * The layout does one big read (`loadStudioData`) and that read throws on
 * anything worse than an un-migrated table — a broken `clips` query must not be
 * mistaken for an empty pipeline (§1 fail loudly). Failing loudly to the *reader*
 * is not the same as showing them a stack trace, so this is the friendly half:
 * the cause stays in the server log, the screen gets a sentence and a retry.
 */
'use client'

import { useEffect } from 'react'

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  useEffect(() => {
    // Next already logs this server-side; this catches the client-navigation case.
    console.error('dashboard failed to load', error)
  }, [error])

  return (
    <div className="mx-auto flex min-h-dvh max-w-prose flex-col items-center justify-center gap-4 px-5 text-center">
      <h1 className="font-display text-page font-semibold text-ink-900">Could Not Load Dashboard</h1>
      <p className="text-body leading-relaxed text-ink-500">
        An error occurred while reading workspace data. The details have been logged — please try again, and if the
        issue persists, check your database connection or migrations.
      </p>
      {error.digest ? (
        <p className="ltr-num font-mono text-mono-sm text-ink-400">Error reference: {error.digest}</p>
      ) : null}
      <button
        type="button"
        onClick={reset}
        className="mt-2 grid h-11 place-items-center rounded-full bg-ink-900 px-6 text-body font-medium text-white transition-colors duration-150 hover:bg-ink-700"
      >
        Try Again
      </button>
    </div>
  )
}
