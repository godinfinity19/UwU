/**
 * ── Where an account's picture may come from ─────────────────────────────────
 *
 * A YouTube channel's picture, as `channels.list` names it in `snippet.thumbnails` (the Data API's channels resource,
 * read 2026-12-04): an address on one of the two hosts YouTube serves channel pictures from. The address is kept with
 * the account and read by the control plane alone (`account-picture.ts`), so a page never talks to the platform and
 * no address a page could name is ever fetched. Pure, so the sign-in, the picture route and their tests share it; the
 * database holds the same rule (migration 0030).
 */

/** The hosts YouTube serves a channel's picture from. */
export const ACCOUNT_PICTURE_HOSTS: readonly string[] = ['yt3.ggpht.com', 'yt3.googleusercontent.com'];

/** The longest address kept: YouTube's are about 120 characters. */
export const ACCOUNT_PICTURE_URL_MAX = 600;

/** Whether an address is a picture an account may be shown with: https, on one of the hosts above, nothing else in it. */
export function isAccountPictureUrl(text: string): boolean {
  if (text.length === 0 || text.length > ACCOUNT_PICTURE_URL_MAX) return false;
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && url.port === '' && url.username === '' && url.password === '' && ACCOUNT_PICTURE_HOSTS.includes(url.hostname);
}

/** Where a page reads an account's picture: the account's picture route on this origin, never the platform's host. */
export function accountPictureRoute(accountId: string): string {
  return `/api/publishing-accounts/${encodeURIComponent(accountId)}/picture`;
}
