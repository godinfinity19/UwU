import 'server-only';

import { isFailure } from '@/lib/action-result';
import { tiktokSettings, youtubeSettings, type OAuthAppSettings } from '@/lib/env';
import { exchangeTikTokCode, readTikTokUser, revokeTikTokToken, tiktokAuthorizeUrl } from '@/lib/tiktok/oauth';
import { readTikTokCreator } from '@/lib/tiktok/posting';
import { dashboardUrl } from '@/lib/urls';
import { exchangeGoogleCode, googleAuthorizeUrl, revokeGoogleToken, YOUTUBE_UPLOAD_SCOPE } from '@/lib/youtube/google';
import { readOwnChannel } from '@/lib/youtube/videos';
import type { PublishingPlatform } from '@/types/db';

import { keepSignedInAccount } from './accounts';
import { challengeOf, CONNECT_COOKIE_TTL_MS, connectStateSchema, newState, newVerifier, sameState, type ConnectState } from './connect-state';
import { platformLogLine, type PlatformError } from './platform-error';
import { seal, unseal } from './sealed';

/**
 * ── Connecting a YouTube channel or a TikTok account (ADR-118) ───────────────
 *
 * As Meta's flow (ADR-108): the platform's dialog opens with a fresh state sealed in a cookie for its callback's path
 * alone; the callback takes the code only with that state, from the same person in the same organisation, once. A
 * channel or an account is kept with both its tokens sealed; a refresh token is never shown to anyone. Whatever
 * happens, the person lands on the Publishing page with one of our words; the platform's own lines go to the
 * server's log. Disconnecting revokes the grant at the platform as well.
 */

export type SignInPlatform = 'youtube' | 'tiktok';

export const SIGN_IN_PLATFORMS = ['youtube', 'tiktok'] as const satisfies readonly SignInPlatform[];
export const SIGN_IN_COOKIE = { youtube: 'uwu_youtube_state', tiktok: 'uwu_tiktok_state' } as const satisfies Record<SignInPlatform, string>;
/** The path a state cookie is sent on: its callback's, and no other. */
export const SIGN_IN_PATH = { youtube: '/auth/youtube', tiktok: '/auth/tiktok' } as const satisfies Record<SignInPlatform, string>;

/** What the person reads after the dialog: connected, they said no, no channel, the posting scope unticked, or failed. */
export const SIGN_IN_OUTCOMES = ['connected', 'denied', 'nochannel', 'scope', 'failed'] as const;
export type SignInOutcome = (typeof SIGN_IN_OUTCOMES)[number];

const CODE_MAX = 4096;

const SETTINGS: Record<SignInPlatform, () => OAuthAppSettings> = { youtube: youtubeSettings, tiktok: tiktokSettings };

/** The address the platform sends the person back to, registered with its app. */
export function signInRedirectUri(platform: SignInPlatform): string {
  return `${dashboardUrl()}/auth/${platform}/callback`;
}

type Who = { readonly orgId: string; readonly userId: string };

/** The platform's dialog for this person and the state to seal for its callback, or what is missing when its app is not set up. */
export async function openSignIn(platform: SignInPlatform, who: Who): Promise<{ readonly url: string; readonly sealed: string } | { readonly missing: readonly string[] }> {
  const app = SETTINGS[platform]();
  if (!app.ok) return { missing: app.missing };
  const state = newState();
  const redirectUri = signInRedirectUri(platform);
  if (platform === 'tiktok') {
    return { url: tiktokAuthorizeUrl({ clientKey: app.clientId, redirectUri, state }), sealed: seal({ state, orgId: who.orgId, userId: who.userId }, CONNECT_COOKIE_TTL_MS) };
  }
  const verifier = newVerifier();
  const url = googleAuthorizeUrl({ clientId: app.clientId, redirectUri, state, challenge: await challengeOf(verifier) });
  return { url, sealed: seal({ state, orgId: who.orgId, userId: who.userId, verifier }, CONNECT_COOKIE_TTL_MS) };
}

/** A refusal on the way back, written to the server's log in the platform's own words. */
function failed(platform: SignInPlatform, where: string, error: PlatformError): SignInOutcome {
  console.error(`[publishing] ${platform} sign-in, ${where}: ${platformLogLine(error)}`);
  return 'failed';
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
  const app = SETTINGS[platform]();
  if (!app.ok) return 'failed';
  return platform === 'youtube'
    ? finishYouTube({ app, code, expected, who: input.who, nowMs: input.nowMs })
    : finishTikTok({ app, code, who: input.who, nowMs: input.nowMs });
}

type Finish = { readonly app: { readonly clientId: string; readonly clientSecret: string }; readonly code: string; readonly who: Who; readonly nowMs: number };

async function finishYouTube(input: Finish & { readonly expected: ConnectState }): Promise<SignInOutcome> {
  if (!input.expected.verifier) return 'failed';
  const signIn = await exchangeGoogleCode({ app: input.app, redirectUri: signInRedirectUri('youtube'), code: input.code, verifier: input.expected.verifier, nowMs: input.nowMs });
  if (!signIn.ok) return failed('youtube', 'exchanging the code', signIn.error);
  const grant = signIn.value;
  // Google lets a person untick a scope on its screen: without the upload scope nothing can be published
  if (!grant.scopes.includes(YOUTUBE_UPLOAD_SCOPE)) {
    await revokeGrant('youtube', grant.refreshToken);
    return 'scope';
  }
  const channel = await readOwnChannel(grant.accessToken);
  if (!channel.ok) return failed('youtube', 'reading the channel', channel.error);
  if (!channel.value) {
    await revokeGrant('youtube', grant.refreshToken);
    return 'nochannel';
  }
  const kept = await keepSignedInAccount(input.who.orgId, input.who.userId, {
    platform: 'youtube',
    externalId: channel.value.id,
    name: channel.value.title,
    handle: channel.value.handle,
    tokens: grant,
  });
  return isFailure(kept) ? 'failed' : 'connected';
}

async function finishTikTok(input: Finish): Promise<SignInOutcome> {
  const app = { clientKey: input.app.clientId, clientSecret: input.app.clientSecret };
  const signIn = await exchangeTikTokCode({ app, redirectUri: signInRedirectUri('tiktok'), code: input.code, nowMs: input.nowMs });
  if (!signIn.ok) return failed('tiktok', 'exchanging the code', signIn.error);
  const grant = signIn.value;
  if (!grant.scopes.includes('video.publish')) {
    await revokeGrant('tiktok', grant.accessToken);
    return 'scope';
  }
  const user = await readTikTokUser(grant.accessToken);
  if (!user.ok) return failed('tiktok', 'reading the account', user.error);
  // the username, for a post's link; the account is kept without it when TikTok does not answer
  const creator = await readTikTokCreator(grant.accessToken);
  const kept = await keepSignedInAccount(input.who.orgId, input.who.userId, {
    platform: 'tiktok',
    externalId: grant.openId,
    name: user.value.name,
    handle: creator.ok ? creator.value.username : null,
    tokens: grant,
  });
  return isFailure(kept) ? 'failed' : 'connected';
}

/**
 * A grant revoked at its platform, when its account is disconnected or a sign-in is not kept: Google's through the
 * refresh token, TikTok's through the access token. A refusal is written to the server's log; nothing waits on it.
 */
export async function revokeGrant(platform: PublishingPlatform, grant: string): Promise<void> {
  if (platform === 'youtube') {
    const revoked = await revokeGoogleToken(grant);
    if (!revoked.ok) console.error(`[publishing] a YouTube grant was not revoked: ${platformLogLine(revoked.error)}`);
    return;
  }
  if (platform === 'tiktok') {
    const app = tiktokSettings();
    if (!app.ok) return;
    const revoked = await revokeTikTokToken({ clientKey: app.clientId, clientSecret: app.clientSecret }, grant);
    if (!revoked.ok) console.error(`[publishing] a TikTok grant was not revoked: ${platformLogLine(revoked.error)}`);
  }
}
