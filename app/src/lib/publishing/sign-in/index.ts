import 'server-only';

import { dashboardUrl } from '@/lib/urls';
import type { PublishingPlatform } from '@/types/db';

import { challengeOf, CONNECT_COOKIE_TTL_MS, connectStateSchema, newState, newVerifier, sameState } from '../connect-state';
import { seal, unseal } from '../sealed';

import { pinterestSignIn } from './pinterest';
import { snapchatSignIn } from './snapchat';
import { tiktokSignIn } from './tiktok';
import type { HeldTokens, SignInOutcome, SignInPlatform, SignInProvider, Who } from './types';
import { vimeoSignIn } from './vimeo';
import { xSignIn } from './x';
import { youtubeSignIn } from './youtube';

/**
 * ── Connecting an account through its platform's own sign-in (ADR-118) ───────
 *
 * As Meta's flow (ADR-108): the platform's dialog opens with a fresh state sealed in a cookie for its callback's path
 * alone (with the PKCE verifier where the platform takes one); the callback takes the code only with that state, from
 * the same person in the same organisation, once. What each platform does its own way is its provider's
 * (`sign-in/<platform>.ts`); an account is kept with both its tokens sealed, a refresh token is never shown to anyone,
 * the person lands on the Publishing page with one of our words, and disconnecting revokes the grant at the platform.
 */

export type { SignInOutcome, SignInPlatform };
export { SIGN_IN_OUTCOMES } from './types';

/** Every platform signed in to through its own OAuth, and its provider. */
const PROVIDERS: Readonly<Record<SignInPlatform, SignInProvider>> = {
  youtube: youtubeSignIn,
  tiktok: tiktokSignIn,
  snapchat: snapchatSignIn,
  x: xSignIn,
  pinterest: pinterestSignIn,
  vimeo: vimeoSignIn,
};

export const SIGN_IN_PLATFORMS = ['youtube', 'tiktok', 'snapchat', 'x', 'pinterest', 'vimeo'] as const satisfies readonly SignInPlatform[];
export const SIGN_IN_COOKIE = {
  youtube: 'uwu_youtube_state',
  tiktok: 'uwu_tiktok_state',
  snapchat: 'uwu_snapchat_state',
  x: 'uwu_x_state',
  pinterest: 'uwu_pinterest_state',
  vimeo: 'uwu_vimeo_state',
} as const satisfies Record<SignInPlatform, string>;
/** The path a state cookie is sent on: its callback's, and no other. */
export const SIGN_IN_PATH = {
  youtube: '/auth/youtube',
  tiktok: '/auth/tiktok',
  snapchat: '/auth/snapchat',
  x: '/auth/x',
  pinterest: '/auth/pinterest',
  vimeo: '/auth/vimeo',
} as const satisfies Record<SignInPlatform, string>;

const CODE_MAX = 4096;

/** Whether each platform's app is set up on this installation, so its sign-in can open. */
export function signInAvailability(): Readonly<Record<SignInPlatform, boolean>> {
  const ready = (platform: SignInPlatform): boolean => PROVIDERS[platform].settings().ok;
  return { youtube: ready('youtube'), tiktok: ready('tiktok'), snapchat: ready('snapchat'), x: ready('x'), pinterest: ready('pinterest'), vimeo: ready('vimeo') };
}

/** Whether a platform is signed in to through its own OAuth (every platform but Meta's). */
export function isSignInPlatform(platform: PublishingPlatform): platform is SignInPlatform {
  return Object.hasOwn(PROVIDERS, platform);
}

/** Whether disconnecting an account asks its platform to withdraw the grant: not where the platform has no revoke. */
export function revokesOnDisconnect(platform: SignInPlatform): boolean {
  return PROVIDERS[platform].revoke !== null;
}

/** The address the platform sends the person back to, registered with its app. */
export function signInRedirectUri(platform: SignInPlatform): string {
  return `${dashboardUrl()}/auth/${platform}/callback`;
}

/** The platform's dialog for this person and the state to seal for its callback, or what is missing when its app is not set up. */
export async function openSignIn(platform: SignInPlatform, who: Who): Promise<{ readonly url: string; readonly sealed: string } | { readonly missing: readonly string[] }> {
  const provider = PROVIDERS[platform];
  const app = provider.settings();
  if (!app.ok) return { missing: app.missing };
  const state = newState();
  const verifier = provider.pkce ? newVerifier() : null;
  const challenge = verifier ? await challengeOf(verifier) : null;
  const url = provider.authorizeUrl({ app, redirectUri: signInRedirectUri(platform), state, challenge });
  const sealed = seal({ state, orgId: who.orgId, userId: who.userId, ...(verifier ? { verifier } : {}) }, CONNECT_COOKIE_TTL_MS);
  return { url, sealed };
}

/** The person back from the platform's dialog: the code taken only with the state sealed for them, then the account kept. */
export async function finishSignIn(
  platform: SignInPlatform,
  input: { readonly url: URL; readonly sealed: string | undefined; readonly who: Who | null; readonly nowMs: number },
): Promise<SignInOutcome> {
  const expected = unseal(input.sealed, connectStateSchema);
  const state = input.url.searchParams.get('state');
  if (!expected || !state || !sameState(state, expected.state)) return 'failed';
  if (input.url.searchParams.has('error')) return 'denied';
  const code = input.url.searchParams.get('code');
  if (!code || code.length > CODE_MAX) return 'failed';
  if (!input.who || input.who.orgId !== expected.orgId || input.who.userId !== expected.userId) return 'failed';
  const provider = PROVIDERS[platform];
  const app = provider.settings();
  if (!app.ok) return 'failed';
  return provider.finish({ app, code, verifier: expected.verifier ?? null, redirectUri: signInRedirectUri(platform), who: input.who, nowMs: input.nowMs });
}

/** A grant revoked at its platform when its account is disconnected; a refusal goes to the server's log, and nothing waits on it. */
export async function revokeGrant(platform: SignInPlatform, tokens: HeldTokens): Promise<void> {
  const provider = PROVIDERS[platform];
  const app = provider.settings();
  if (!app.ok || !provider.revoke) return;
  await provider.revoke(app, tokens);
}
