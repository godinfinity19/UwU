import type { SignInOutcome, SignInPlatform } from '@/lib/publishing/sign-in';

/**
 * The channel a YouTube sign-in just kept, for the notice that says it was connected: the YouTube account written
 * last, since keeping an account stamps it connected now (a channel connected again too). Null for any other word a
 * callback sent the person back with. Pure, so its test needs no page.
 */
export function justConnectedChannel<A extends { readonly platform: string; readonly connectedAt: string }>(
  accounts: readonly A[],
  signIn: { readonly platform: SignInPlatform; readonly outcome: SignInOutcome } | null,
): A | null {
  if (signIn?.platform !== 'youtube' || signIn.outcome !== 'connected') return null;
  let newest: A | null = null;
  for (const account of accounts) {
    if (account.platform === 'youtube' && (newest === null || account.connectedAt > newest.connectedAt)) newest = account;
  }
  return newest;
}
