import type { OAuthAppSettings } from '@/lib/env';
import type { PublishingPlatform } from '@/types/db';

/**
 * ── A platform a person signs in to through its own OAuth (ADR-118) ──────────
 *
 * Every platform but Facebook and Instagram (Meta's own flow, `meta-flow.ts`): a provider per platform opens its
 * dialog, takes the code back, keeps the account, and revokes the grant when the account goes. Typed over the
 * platforms the database keeps, so a platform added there does not compile until it has a provider.
 */

export type SignInPlatform = Exclude<PublishingPlatform, 'facebook' | 'instagram'>;

/** What the person reads after the dialog: connected, they said no, no channel, a posting scope unticked, or failed. */
export const SIGN_IN_OUTCOMES = ['connected', 'denied', 'nochannel', 'scope', 'failed'] as const;
export type SignInOutcome = (typeof SIGN_IN_OUTCOMES)[number];

/** An app's two values, as each platform names them (Google's client id and secret, TikTok's client key and secret…). */
export type AppKeys = { readonly clientId: string; readonly clientSecret: string };

export type Who = { readonly orgId: string; readonly userId: string };

/** The tokens an account was kept with, as a platform's revoke takes them. */
export type HeldTokens = { readonly access: string; readonly refresh: string | null };

/** What finishing a sign-in works with: the app, the code, the PKCE verifier where the flow used one, the person. */
export type FinishInput = {
  readonly app: AppKeys;
  readonly code: string;
  readonly verifier: string | null;
  readonly redirectUri: string;
  readonly who: Who;
  readonly nowMs: number;
};

export type SignInProvider = {
  /** the platform's app on this installation, or what is missing */
  readonly settings: () => OAuthAppSettings;
  /** whether the dialog takes a PKCE challenge, so the cookie carries the verifier */
  readonly pkce: boolean;
  /** the platform's dialog for this person */
  readonly authorizeUrl: (input: { readonly app: AppKeys; readonly redirectUri: string; readonly state: string; readonly challenge: string | null }) => string;
  /** the code exchanged, the account read and kept; our word for how it ended, the platform's in the server's log */
  readonly finish: (input: FinishInput) => Promise<SignInOutcome>;
  /** the grant revoked at the platform, with whichever token it takes; null where the platform has no revoke */
  readonly revoke: ((app: AppKeys, tokens: HeldTokens) => Promise<void>) | null;
};
