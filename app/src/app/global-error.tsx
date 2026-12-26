'use client'

import { useEffect, useSyncExternalStore, type CSSProperties, type JSX } from 'react'

import { useReloadOnce } from '@/components/errors/use-reload-once'
import { DEFAULT_LOCALE, dirOf, translatorFor } from '@/lib/i18n'
import { reportClientError } from '@/lib/observability/client'
import { readCookieLocale } from '@/lib/prefs'
import { openAgain } from '@/lib/reload-once'
import { isFromEarlierBuild } from '@/lib/stale-build'

const PAGE: CSSProperties = {
  margin: 0,
  minHeight: '100vh',
  display: 'grid',
  placeItems: 'center',
  padding: '0 24px',
  background: '#f7f8fc',
  color: '#121115',
  fontFamily: '"Segoe UI", -apple-system, BlinkMacSystemFont, Tahoma, sans-serif',
}
const COLUMN: CSSProperties = { maxWidth: '38rem', padding: '24px 0', textAlign: 'center' }
const TITLE: CSSProperties = { margin: 0, fontSize: '26px', fontWeight: 600, lineHeight: 1.4 }
const BODY: CSSProperties = { margin: '14px 0 0', fontSize: '15px', lineHeight: 1.85, color: '#424049' }
const REFERENCE: CSSProperties = { margin: '20px 0 0', fontSize: '12.5px', color: '#424049' }
const RELOAD: CSSProperties = {
  marginTop: '26px',
  minHeight: '48px',
  padding: '0 28px',
  borderRadius: '999px',
  border: 0,
  background: '#f6ada9',
  color: '#121115',
  fontSize: '15px',
  fontWeight: 600,
  fontFamily: 'inherit',
  cursor: 'pointer',
}

const neverChanges = (): (() => void) => () => undefined

/**
 * The last resort: what stands when a failure escapes every route's own boundary (`components/errors/PageError.tsx`),
 * so a failure of a layout or of the first drawing. It replaces the root layout, so it ships its own <html> and <body>
 * and cannot lean on the app's fonts or CSS: every style here is inline, and its language is read from the cookie.
 *
 * It says "an earlier version" only where that is the cause (ISSUES `BUG-125`: it said so of every failure), and such a
 * page opens itself again, once, before it says anything.
 */
export default function GlobalError({ error }: { error: Error & { digest?: string }; reset: () => void }): JSX.Element {
  const locale = useSyncExternalStore(neverChanges, () => readCookieLocale() ?? DEFAULT_LOCALE, () => DEFAULT_LOCALE)
  const t = translatorFor(locale)
  const stale = isFromEarlierBuild(error)
  const isOpening = useReloadOnce(stale)
  // What escaped every boundary goes to the error tracker when reporting is on (ADR-130); a tab from an earlier
  // build is not reported.
  useEffect(() => reportClientError(error), [error])

  return (
    <html lang={locale} dir={dirOf(locale)}>
      <body style={PAGE}>
        <main style={COLUMN}>
          {isOpening ? (
            <p role="status" style={BODY}>{t('err.stale.opening')}</p>
          ) : (
            <>
              <h1 style={TITLE}>{t(stale ? 'err.stale.title' : 'err.page.title')}</h1>
              <p style={BODY}>{t(stale ? 'err.stale.body' : 'err.page.body')}</p>
              <button type="button" onClick={openAgain} style={RELOAD}>{t('action.reload')}</button>
              {/* The digest is the only handle on the server's log for this error, so it is shown: quoting it turns "it broke" into something findable. */}
              {error.digest ? <p style={REFERENCE}>{t('err.page.ref', { ref: error.digest })}</p> : null}
            </>
          )}
        </main>
      </body>
    </html>
  )
}
