import type { MessageKey } from '@/lib/messages';

/**
 * The reasons a sign-in comes back to `/login?error=…`, one name each: written by the action or the callback that
 * failed, read by the sign-in page. Until 2026-11-20 nothing read them and every failure came back as a blank form
 * (ISSUES BUG-34). A value the page does not know is ignored, never shown.
 */
export const SIGN_IN_ERRORS = {
  /** Google is switched off in Supabase Auth */
  googleOff: 'google_off',
  /** Google refused the sign-in's code, or Supabase refused Google's ID token (`/auth/google/callback`) */
  googleStart: 'google_oauth',
  /** the code coming back was missing, expired or refused (a cancelled Google sign-in comes back this way too) */
  callback: 'auth_callback',
} as const;

// a Map, not an object: `?error=constructor` must not read the prototype (ISSUES BUG-6)
const SAYINGS: ReadonlyMap<string, MessageKey> = new Map<string, MessageKey>([
  [SIGN_IN_ERRORS.googleOff, 'auth.err.googleOff'],
  [SIGN_IN_ERRORS.googleStart, 'auth.err.googleStart'],
  [SIGN_IN_ERRORS.callback, 'auth.err.callback'],
]);

/** What the sign-in page says for its `?error=`, or null for a value it does not know. */
export function signInErrorSaying(value: unknown): MessageKey | null {
  return typeof value === 'string' ? (SAYINGS.get(value) ?? null) : null;
}
