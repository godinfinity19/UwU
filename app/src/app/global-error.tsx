'use client'

import { useEffect, type JSX } from 'react'

import { reportClientError } from '@/lib/observability/client'

/**
 * The last resort — what renders when an error escapes every route boundary,
 * including a failure during hydration.
 *
 * ## The specific event this exists for
 *
 * Every deploy replaces `.next/static`, so its asset filenames change. A browser
 * that has had a page open across a deploy still holds the OLD page and asks for
 * the OLD chunk names; the server answers 404 with an HTML error document, the
 * stylesheet is refused for its MIME type, the JavaScript chunk resolves to
 * nothing, and React fails to hydrate. Nothing is broken — the tab is simply from
 * a version that no longer exists.
 *
 * Until now that surfaced as Next's own default: «Application error: a
 * client-side exception has occurred (see the browser console for more
 * information)» — English, alarming, and its only advice is to open a developer
 * console. For the owner of a live product that reads as data loss.
 *
 * So this says what actually happened and offers the one action that fixes it.
 * The reload is `location.reload()` rather than `reset()` because `reset()` only
 * re-renders the same broken tree from the same stale chunks; the page has to be
 * fetched again to pick up the new build.
 *
 * `global-error.tsx` replaces the root layout when it renders, so it must ship
 * its own <html> and <body> — and it cannot rely on the app's fonts or CSS,
 * which is why every style here is inline.
 */
export default function GlobalError({
  error,
}: {
  error: Error & { digest?: string }
  reset: () => void
}): JSX.Element {
  // What escaped every boundary goes to the error tracker when reporting is on (ADR-130); a tab from an earlier
  // build, the case this page was written for, is not reported.
  useEffect(() => reportClientError(error), [error])

  return (
    <html lang="en" dir="ltr">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'grid',
          placeItems: 'center',
          background: '#fbfaf7',
          color: '#18171a',
          fontFamily:
            '"Segoe UI", -apple-system, BlinkMacSystemFont, Tahoma, sans-serif',
          padding: '24px',
        }}
      >
        <main style={{ maxWidth: '38rem', textAlign: 'center' }}>
          <p
            style={{
              margin: 0,
              fontSize: '11px',
              fontWeight: 600,
              letterSpacing: '0.09em',
              color: '#918f98',
            }}
          >
            NEW VERSION AVAILABLE
          </p>

          <h1 style={{ margin: '10px 0 0', fontSize: '26px', fontWeight: 600, lineHeight: 1.4 }}>
            This page is from an earlier build
          </h1>

          <p
            style={{
              margin: '14px 0 0',
              fontSize: '15px',
              lineHeight: 1.85,
              color: '#4c4a52',
            }}
          >
            An update was deployed while this tab was open, so the browser requested assets from a previous release.
            <br />
            <strong style={{ color: '#18171a' }}>Nothing was lost</strong> — your workspace data and connections are safe.
            Simply reload the page to continue.
          </p>

          <button
            type="button"
            onClick={() => window.location.reload()}
            style={{
              marginTop: '26px',
              minHeight: '48px',
              padding: '0 28px',
              borderRadius: '10px',
              border: 0,
              background: '#18171a',
              color: '#ffffff',
              fontSize: '15px',
              fontWeight: 600,
              fontFamily: 'inherit',
              cursor: 'pointer',
            }}
          >
            Reload Page
          </button>

          <p style={{ margin: '18px 0 0', fontSize: '12.5px', lineHeight: 1.8, color: '#716f78' }}>
            If this persists after reloading, press{' '}
            <kbd
              style={{
                fontFamily: 'ui-monospace, Consolas, monospace',
                background: '#f0eee9',
                border: '1px solid #e7e5e0',
                borderRadius: '5px',
                padding: '2px 6px',
                direction: 'ltr',
                display: 'inline-block',
              }}
            >
              Ctrl + Shift + R
            </kbd>{' '}
            to bypass the browser cache.
          </p>

          {/* The digest is the only handle on the server-side log for this error,
              so it is shown rather than hidden — quoting it turns "it broke" into
              something findable. */}
          {error.digest && (
            <p
              style={{
                margin: '20px 0 0',
                fontFamily: 'ui-monospace, Consolas, monospace',
                fontSize: '11px',
                color: '#b8b6be',
                direction: 'ltr',
              }}
            >
              {error.digest}
            </p>
          )}
        </main>
      </body>
    </html>
  )
}
