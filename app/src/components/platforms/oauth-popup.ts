'use client'

import { useEffect, useRef } from 'react'

/**
 * Connecting a platform, without a refresh — and without a realtime service.
 *
 * The owner's complaint was exact: you sign in on Facebook, you come back, and
 * the card still says "Disconnected" until you reload. The reflex answer to that is a
 * realtime database. It is the wrong answer, because it misreads whose event
 * this is: a realtime channel exists so that a browser can learn about something
 * that happened SOMEWHERE ELSE — another user, a worker, a webhook. This event
 * happens in this person's own hands, in a window this page opened. The parent
 * does not need to be told by a server. It needs to be told by its child.
 *
 * So: open the OAuth start route in a popup, let the callback land on
 * `/auth/done`, and have that page post one same-origin message back and close.
 * Zero infrastructure, zero cost, zero latency, works with the vault staying
 * exactly as locked as it is (a realtime subscription could not read
 * `org_secrets` at all — RLS denies anon every row, which is the point of it).
 *
 * Popups are blocked when they are not opened inside a user gesture, so
 * `openOAuthPopup` is only ever called straight out of a click, and it reports
 * failure so the caller can fall back to a full-page navigation. That fallback
 * is not a degraded mode — it is the flow that shipped before this file, and it
 * still works, which is why `/auth/done` also forwards itself when it finds no
 * opener.
 */

const CHANNEL = 'rf-oauth'
const POPUP_FEATURES = 'width=620,height=780,menubar=no,toolbar=no,location=yes,status=no'

export type OAuthResult = {
  /** The platform that connected, when it did. */
  ok: string | null
  /** The platform that failed, when it did. */
  error: string | null
  /** Machine-readable failure reason (see OAUTH_ERROR_AR). */
  reason: string | null
  /** A route the opener should navigate to — Meta's page picker. */
  redirect: string | null
}

function isOAuthMessage(data: unknown): data is OAuthResult & { channel: string } {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { channel?: unknown }).channel === CHANNEL
  )
}

/**
 * Open the platform's sign-in in a child window.
 *
 * @returns `true` when the window opened — the caller should then wait for the
 *          message. `false` when the browser blocked it, and the caller must
 *          navigate the top window instead.
 */
export function openOAuthPopup(platform: string, onAbandoned?: () => void): boolean {
  const url = `/api/connections/${platform}/oauth/start?popup=1`
  const win = window.open(url, `rf-oauth-${platform}`, POPUP_FEATURES)
  if (!win) return false
  win.focus()

  /**
   * Watch for the window closing WITHOUT an answer.
   *
   * Somebody opens the platform's consent screen, changes their mind, and hits
   * the X. No message is ever posted, so the button that said "opening the
   * sign-in window…" said it forever — and a control stuck in a loading state
   * is worse than one that failed, because there is nothing to press and
   * nothing to read. The page had to be reloaded to try again.
   *
   * `window.closed` is the only signal available: the popup is cross-origin for
   * most of its life (it is on tiktok.com or facebook.com), so `unload` and
   * every other event on it are unreachable. Polling that one boolean is not a
   * workaround — it is the API.
   *
   * A success ALSO closes the window, which fires this too. That is harmless:
   * both paths mean "no longer in flight", and the result arrives on its own
   * channel.
   */
  if (onAbandoned) {
    const poll = window.setInterval(() => {
      if (!win.closed) return
      window.clearInterval(poll)
      onAbandoned()
    }, 400)
    /* Stop watching after the state cookie's own lifetime. A popup left open
       for ten minutes cannot complete anyway — the CSRF state has expired — so
       there is nothing left to wait for and no reason to keep a timer alive. */
    window.setTimeout(() => window.clearInterval(poll), 10 * 60_000)
  }
  return true
}

/**
 * Listen for the popup's answer.
 *
 * Origin-checked, because a `message` handler that does not check its sender is
 * a hole in the page: any window that has a reference to this one may post to
 * it. Same-origin only, and the payload is validated by shape before it is
 * handed on.
 */
export function useOAuthMessage(onResult: (result: OAuthResult) => void): void {
  const handler = useRef(onResult)
  handler.current = onResult

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return
      if (!isOAuthMessage(event.data)) return
      handler.current({
        ok: event.data.ok ?? null,
        error: event.data.error ?? null,
        reason: event.data.reason ?? null,
        redirect: event.data.redirect ?? null,
      })
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])
}
