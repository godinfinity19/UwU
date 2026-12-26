/**
 * A page from an earlier build opens itself again, once (ISSUES `BUG-125`).
 *
 * Every release renames the server actions and the chunks, so a tab left open over one fails at its next press and only
 * a fresh page cures it (`lib/stale-build.ts`). Asking the person to press "reload" for that stopped them in front of a
 * screen for a cause of ours. The page does it by itself, at most once in a while, so one that keeps failing ends on
 * its screen and never goes round; and it says so when it is back, since what was typed or pressed last may be gone.
 */

/** When this tab last opened itself again, as milliseconds. */
const RELOADED_AT = 'uwu-reloaded-at'
/** Set until the person has been told. */
const RELOAD_UNTOLD = 'uwu-reload-untold'

/** Longer than the slowest page takes to open and fail again, shorter than the time between two releases. */
export const AGAIN_AFTER_MS = 5 * 60_000

/**
 * Opens this address again by a plain visit. `location.reload()` repeats the request that brought the page, which for a
 * form sent before the scripts ran is the form itself.
 */
export function openAgain(): void {
  const here = new URL(window.location.href)
  // an address with a fragment is only scrolled to, never fetched again
  here.hash = ''
  window.location.replace(here.href)
}

/** Opens the page again unless it did so a moment ago; false when it stays, so the caller shows a way on. */
export function reloadOnce(): boolean {
  if (!markReload()) return false
  openAgain()
  return true
}

/** Whether this page is the one that came back by itself; true once. */
export function takeReloadNotice(): boolean {
  try {
    const { sessionStorage } = window
    if (!sessionStorage.getItem(RELOAD_UNTOLD)) return false
    sessionStorage.setItem(RELOAD_UNTOLD, '')
    return true
  } catch {
    return false
  }
}

/** Notes the visit about to be made; false when one was made a moment ago, or when the browser keeps no note of it. */
function markReload(): boolean {
  try {
    const { sessionStorage } = window
    const last = Number(sessionStorage.getItem(RELOADED_AT))
    if (Date.now() - last < AGAIN_AFTER_MS) return false
    sessionStorage.setItem(RELOADED_AT, String(Date.now()))
    sessionStorage.setItem(RELOAD_UNTOLD, 'yes')
    return true
  } catch {
    return false
  }
}
