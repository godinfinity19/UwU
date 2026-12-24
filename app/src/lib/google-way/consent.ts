import 'server-only';

import { z } from 'zod';

import type { Failure } from '@/lib/action-result';
import { youtubeSettings } from '@/lib/env';
import { exchangePortabilityCode, portabilityConsentUrl, revokePortabilityGrant } from '@/lib/google-portability';
import { keepGrant, removeGrant } from '@/lib/portability';
import { challengeOf, CONNECT_COOKIE_TTL_MS, connectStateSchema, newState, newVerifier, sameState } from '@/lib/publishing/connect-state';
import { platformLogLine } from '@/lib/publishing/platform-error';
import { seal, unseal } from '@/lib/publishing/sealed';
import { signInRedirectUri } from '@/lib/publishing/sign-in';
import { isDoorOpenFor } from '@/lib/templates/content-repost/door-trials';
import { CHANNEL_ID } from '@/lib/youtube/ids';

/**
 * ── The consent to have Google hand the videos over, there and back (ADR-215) ─
 *
 * A consent of its own, for its one scope, beside the YouTube connection and never through it. It comes back to the
 * address the YouTube connection comes back to, since a new address would start Google's brand review again: the state
 * sealed in that callback's cookie says which of the two it was, so neither code is ever taken for the other. The
 * person answers for one channel, the one they picked a video on, and comes back to that video.
 */

const consentState = connectStateSchema.required({ verifier: true }).extend({
  consent: z.literal('export'),
  channelId: z.string().regex(CHANNEL_ID),
  /** the listed video they picked, by its row */
  videoRowId: z.guid(),
});

const CODE_MAX = 4096;

export const CONSENT_OUTCOMES = ['given', 'denied', 'scope', 'failed'] as const;
export type ConsentOutcome = (typeof CONSENT_OUTCOMES)[number];

type Who = { readonly orgId: string; readonly userId: string };

/** Whether what the callback's cookie seals is this consent's. */
export function isExportConsent(sealed: string | undefined): boolean {
  return unseal(sealed, consentState) !== null;
}

/** Google's dialog for this person and the state to seal for its callback, or what this installation lacks. */
export async function openExportConsent(who: Who, video: { readonly channelId: string; readonly rowId: string }): Promise<{ readonly url: string; readonly sealed: string } | { readonly missing: readonly string[] }> {
  const app = youtubeSettings();
  if (!app.ok) return { missing: app.missing };
  const state = newState();
  const verifier = newVerifier();
  const url = portabilityConsentUrl({ clientId: app.clientId, redirectUri: signInRedirectUri('youtube'), state, challenge: await challengeOf(verifier) });
  const value = { consent: 'export', state, verifier, orgId: who.orgId, userId: who.userId, channelId: video.channelId, videoRowId: video.rowId };
  return { url, sealed: seal(value, CONNECT_COOKIE_TTL_MS) };
}

export type FinishedConsent = { readonly outcome: ConsentOutcome; readonly videoRowId: string | null };

/** The person back from Google's dialog: the code taken only with the state sealed for them, then the grant kept. */
export async function finishExportConsent(input: { readonly url: URL; readonly sealed: string | undefined; readonly who: Who | null; readonly nowMs: number }): Promise<FinishedConsent> {
  const expected = unseal(input.sealed, consentState);
  const state = input.url.searchParams.get('state');
  if (!expected || !state || !sameState(state, expected.state)) return { outcome: 'failed', videoRowId: null };
  const { videoRowId, channelId, verifier } = expected;
  if (input.url.searchParams.has('error')) return { outcome: 'denied', videoRowId };
  const code = input.url.searchParams.get('code');
  const isTheirs = input.who?.orgId === expected.orgId && input.who.userId === expected.userId;
  const app = youtubeSettings();
  if (!code || code.length > CODE_MAX || !isTheirs || !isDoorOpenFor(expected.orgId, 'automatic') || !app.ok) return { outcome: 'failed', videoRowId };

  const exchanged = await exchangePortabilityCode({ app, redirectUri: signInRedirectUri('youtube'), code, verifier, nowMs: input.nowMs });
  if (!exchanged.ok) {
    console.error(`[google-way] exchanging the consent’s code: ${platformLogLine(exchanged.error)}`);
    return { outcome: exchanged.error.kind === 'permission' ? 'scope' : 'failed', videoRowId };
  }
  const kept = await keepGrant(expected.orgId, { channelId, personId: expected.userId, tokens: exchanged.value });
  return { outcome: kept === true ? 'given' : 'failed', videoRowId };
}

/**
 * A channel's grant ended because the person asked: ours removed first, so nothing here uses it again whatever Google
 * answers, then Google's. Google may end the YouTube connection with it, which the page says before the press.
 */
export async function leaveExport(orgId: string, channelId: string): Promise<true | Failure> {
  const removed = await removeGrant(orgId, channelId);
  if ('key' in removed) return removed;
  const revoked = await revokePortabilityGrant(removed.refreshToken);
  if (!revoked.ok) console.error(`[google-way] a grant was not revoked at Google: ${platformLogLine(revoked.error)}`);
  return true;
}
