'use client'

import { useEffect } from 'react'

import { oauthReturnPath } from '@/lib/oauth/return-path'
import { usePrefs } from '@/lib/prefs'

/**
 * The popup's last frame.
 *
 * Everything about a "connect your account" flow is caused by the person sitting
 * in front of the window — which is why it does not need a realtime database to
 * report itself. It needs the child window to tell its parent what happened. That
 * is one `postMessage` and a `close()`, it costs nothing, it works offline, and
 * it is instant in a way no polling interval can be.
 *
 * Two guarantees make it safe:
 *   · the message is posted to `window.location.origin` ONLY, so it can never be
 *     read by a page on another domain;
 *   · it carries no token and no secret — just which platform, and whether it
 *     worked. The credential went into the encrypted vault server-side and never
 *     touched this window.
 *
 * If there is no opener (the popup was blocked and the browser navigated the top
 * window instead, or somebody opened this URL directly) it degrades to the
 * original behaviour and forwards to /connections with the same query. Nothing
 * about this page is required for the product to work — it only removes a
 * refresh.
 */

export const dynamic = 'force-static'

const CHANNEL = 'rf-oauth'

export default function OAuthDonePage() {
  const { locale, dir } = usePrefs()
  const isAr = locale === 'ar'

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    /* `?redirect=` is attacker-controllable — anyone can link to this page. Only an
       allow-listed in-app path survives; anything else reads as "no redirect" and
       the page falls back to /connections (SEC-30). */
    const redirect = oauthReturnPath(params.get('redirect'))
    const payload = {
      channel: CHANNEL,
      ok: params.get('oauth_ok'),
      error: params.get('oauth_error'),
      reason: params.get('reason'),
      redirect,
    }

    const opener = window.opener as Window | null
    if (opener && !opener.closed) {
      opener.postMessage(payload, window.location.origin)
      window.close()
      return
    }

    /* No opener: this is a normal navigation now. Send the person where the
       popup would have sent its parent, carrying the same information. */
    const target = new URL(redirect ?? '/connections', window.location.origin)
    if (!redirect) {
      if (payload.ok) target.searchParams.set('oauth_ok', payload.ok)
      if (payload.error) target.searchParams.set('oauth_error', payload.error)
      if (payload.reason) target.searchParams.set('reason', payload.reason)
    }
    window.location.replace(target.toString())
  }, [])

  /* Visible for the fraction of a second before `close()` lands — and for
     longer if the browser refuses to close a window it did not script-open. So
     it says something true rather than nothing. */
  return (
    <main
      dir={dir}
      className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas px-6 text-center"
    >
      <div
        aria-hidden
        className="h-8 w-8 animate-spin rounded-full border-2 border-ink-200 border-t-brand"
      />
      <p className="text-body font-medium text-ink-900">
        {isAr ? 'تم — نعود بك الآن' : 'Connected — redirecting you now'}
      </p>
      <p className="max-w-[36ch] text-xs leading-relaxed text-ink-500">
        {isAr
          ? 'يمكنك إغلاق هذه النافذة إن بقيت مفتوحة. حالة الاتصال تحدّثت بالفعل في اللوحة.'
          : 'You can safely close this window if it stays open. Your connection status has already been updated in the dashboard.'}
      </p>
    </main>
  )
}
