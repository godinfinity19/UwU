/** What the page says of the automatic way: who agreed, and the videos that wait for Google. Client-safe. */

import type { MessageKey } from '@/lib/messages';

/** What a video waits for: us to ask, Google to finish, the next copy Google allows, or its run to start. */
export type WaitKind = 'soon' | 'preparing' | 'next-day' | 'ready';

export type GoogleWait = {
  readonly jobId: string;
  readonly title: string;
  readonly picture: string;
  readonly standing:
    | { readonly kind: WaitKind; /** the latest it takes, where Google says one */ readonly until: string | null }
    /** it will not come this way: why, as its sentence */
    | { readonly kind: 'stopped'; readonly why: MessageKey };
};

/** A channel Google hands the videos of over, and until when, where Google named an end. */
export type GoogleGrant = { readonly channelId: string; readonly channel: string; readonly until: string | null };

/** How the person came back from Google's dialog: they agreed, said no, left the permission out, or it failed. */
export const CONSENT_OUTCOMES = ['given', 'denied', 'scope', 'failed'] as const;
export type ConsentOutcome = (typeof CONSENT_OUTCOMES)[number];

export type GoogleView = { readonly grants: readonly GoogleGrant[]; readonly waits: readonly GoogleWait[] };
