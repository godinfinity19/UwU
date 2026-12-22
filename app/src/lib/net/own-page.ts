/**
 * Whether a page of the dashboard's own origin asked, as Next requires of a server action: every `POST` route a page
 * calls asks this first (ADR-169). `same-site` is refused: a customer's engine may stand on a name beside ours, and
 * the session's cookie goes with what its pages send. A browser that does not say is let through, as at sign-out.
 */
export function isFromOwnPage(request: Request): boolean {
  const site = request.headers.get('sec-fetch-site')
  return site === null || site === 'same-origin'
}
