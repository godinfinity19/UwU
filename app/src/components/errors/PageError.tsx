'use client'

import { useEffect } from 'react'

import { hushMascot } from '@/components/uwu/useMascot'
import { cn } from '@/lib/cn'
import { reportClientError } from '@/lib/observability/client'
import { useT } from '@/lib/prefs'
import { openAgain } from '@/lib/reload-once'
import { isFromEarlierBuild } from '@/lib/stale-build'

import { useReloadOnce } from './use-reload-once'

const BUTTON =
  'mt-2 grid h-11 place-items-center brand-fill rounded-full px-6 text-body font-medium transition-transform duration-150 ease-brand active:scale-[0.97]'

/** What a route's `error.tsx` is handed by Next. */
export interface PageErrorProps {
  error: Error & { digest?: string }
  reset: () => void
}

/**
 * What stands in a page's place when it failed: a sentence in the reader's language and a way on. The cause stays in
 * the server's log and the error tracker; a reader never sees a stack trace.
 *
 * One failure has another way on. A page left open across a release runs the previous build: its next server action is
 * unknown to the new server and its chunks are gone (ISSUES `INF-8`), and `reset()` would draw the same old code. Such
 * a page opens itself again, once (`BUG-125`); if it fails the same way again, or `holdsWork` says that a fresh page
 * would lose something, it says why and leaves the reload to the person.
 */
export function PageError({ error, reset, holdsWork = false, className }: PageErrorProps & { holdsWork?: boolean; className?: string }) {
  const t = useT()
  const stale = isFromEarlierBuild(error)
  const isOpening = useReloadOnce(stale && !holdsWork)
  useEffect(() => {
    // Next already logs this server-side; this catches the client-navigation case.
    console.error('page failed to load', error)
    reportClientError(error)
    // whatever it was saying it was at ("On it…") failed with the page
    hushMascot()
  }, [error])

  return (
    <div className={cn('mx-auto flex max-w-prose flex-col items-center justify-center gap-4 px-5 text-center', className)}>
      {isOpening ? (
        <p role="status" className="text-body text-ink-600">{t('err.stale.opening')}</p>
      ) : (
        <>
          <h1 className="font-display text-page font-semibold text-ink-900">{t(stale ? 'err.stale.title' : 'err.page.title')}</h1>
          <p className="text-body leading-relaxed text-ink-600">{t(stale ? 'err.stale.body' : 'err.page.body')}</p>
          {error.digest && !stale ? <p className="ltr-num font-mono text-mono-sm text-ink-600">{t('err.page.ref', { ref: error.digest })}</p> : null}
          <button type="button" onClick={stale ? openAgain : reset} className={BUTTON}>
            {t(stale ? 'action.reload' : 'action.retry')}
          </button>
        </>
      )}
    </div>
  )
}
