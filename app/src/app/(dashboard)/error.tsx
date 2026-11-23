/**
 * The dashboard's error boundary.
 *
 * The layout does one big read (`loadWorkspace`) and that read throws on
 * anything worse than an un-migrated table — a broken query must not be
 * mistaken for an empty workspace (§1 fail loudly). Failing loudly to the
 * reader is not the same as showing them a stack trace, so this is the friendly
 * half: the cause stays in the server log, the screen gets a sentence and a way
 * on.
 *
 * One failure has a different way on. A page left open across a deploy runs
 * the previous build: its next server action is unknown to the new server and
 * its chunks are gone (ISSUES `INF-8`). `reset()` would re-render the same old
 * code, so that case offers a reload instead.
 */
'use client'

import { useEffect } from 'react'

import { reportClientError } from '@/lib/observability/client'
import { useT } from '@/lib/prefs'
import { isFromEarlierBuild } from '@/lib/stale-build'

const BUTTON =
  'mt-2 grid h-11 place-items-center brand-fill rounded-full px-6 text-body font-medium transition-transform duration-150 ease-brand active:scale-[0.97]'

export default function DashboardError({
  error,
  reset,
}: {
  error: Error & { digest?: string }
  reset: () => void
}) {
  const t = useT()
  const stale = isFromEarlierBuild(error)
  useEffect(() => {
    // Next already logs this server-side; this catches the client-navigation case.
    console.error('dashboard failed to load', error)
    reportClientError(error)
  }, [error])

  return (
    <div className="mx-auto flex min-h-dvh max-w-prose flex-col items-center justify-center gap-4 px-5 text-center">
      <h1 className="font-display text-page font-semibold text-ink-900">{t(stale ? 'err.stale.title' : 'err.page.title')}</h1>
      <p className="text-body leading-relaxed text-ink-600">{t(stale ? 'err.stale.body' : 'err.page.body')}</p>
      {error.digest && !stale ? (
        <p className="ltr-num font-mono text-mono-sm text-ink-600">{t('err.page.ref', { ref: error.digest })}</p>
      ) : null}
      {stale ? (
        <button type="button" onClick={() => window.location.reload()} className={BUTTON}>
          {t('action.reload')}
        </button>
      ) : (
        <button type="button" onClick={reset} className={BUTTON}>
          {t('action.retry')}
        </button>
      )}
    </div>
  )
}
