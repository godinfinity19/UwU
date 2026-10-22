import { safeRedirectPath } from '@/lib/net/safe-redirect'

/**
 * Where an OAuth round-trip may send the person once the platform has answered.
 *
 * Kept apart from `lib/oauth/index.ts` on purpose: both readers of it run in the
 * browser (`/auth/done` and the connections grid that the popup reports back to),
 * and `index.ts` pulls in the server-only vault. Every `selection.route` a provider
 * declares in `providers.ts` must sit under one of these prefixes, or the picker it
 * names becomes unreachable — which fails visibly, never open.
 */
export const OAUTH_RETURN_PREFIXES = ['/connections'] as const

/** The allow-listed in-app path for `raw`, or `null` to fall back to the default landing. */
export function oauthReturnPath(raw: string | null | undefined): string | null {
  return safeRedirectPath(raw, OAUTH_RETURN_PREFIXES)
}
