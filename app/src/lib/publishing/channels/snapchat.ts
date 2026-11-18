import 'server-only';

import { postSpotlight, postStory, spotlightState, uploadSnapMedia } from '@/lib/snapchat/posting';

import { withHashtags } from '../options/compose';
import { SNAPCHAT } from '../options/limits';
import { snapchatOptionsSchema } from '../options/schema';
import type { SnapchatOptions } from '../options/types';
import { settlePublication } from '../publications';

import { iso, keptUnder, openClip, refused, restedFor, unread } from './shared';
import type { AdvanceStep, Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip as a Snapchat Spotlight or Story (ADR-119) ────────────────────────
 *
 * Uploaded to the public profile as Snap asks, encrypted (`lib/snapchat/posting.ts`), then posted as a Spotlight
 * (its words in their language, a link) or a Story (its days, a link). A Spotlight goes through Snap's review and is
 * asked about every five minutes until it is live or rejected; a Story answers no id to follow, so it is up once
 * Snap has taken it. Snap's API schedules nothing: a snap for later is held by the control plane.
 */

/** How long between two asks about one Spotlight in Snap's review, which takes minutes to hours. */
const REVIEW_ASK_MS = 5 * 60_000;

/** Whether a clip's length is one Snap takes; a length the run did not report is left for Snap to judge. */
const fitsSnap = (seconds: number | null): boolean => seconds === null || (seconds >= SNAPCHAT.secondsMin && seconds <= SNAPCHAT.secondsMax);

/** The clip uploaded and posted as the kind chosen. */
async function post({ orgId, account, clip, settle }: SendStep, options: SnapchatOptions, words: string, nowMs: () => number): Promise<PublishOutcome> {
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  const media = await uploadSnapMedia({ token: account.token, profileId: account.externalId, clip: bytes, name: `clip-${clip.n}.mp4` });
  if (!media.ok) return refused(orgId, account, media.error, settle);
  const target = { token: account.token, profileId: account.externalId, mediaId: media.value.mediaId, link: options.link || null };
  if (options.kind === 'story') {
    const story = await postStory({ ...target, days: options.storyDays });
    if (!story.ok) return refused(orgId, account, story.error, settle);
    return settle('published', null, { published_at: iso(nowMs()) });
  }
  const spotlight = await postSpotlight({ ...target, description: words, locale: options.locale });
  if (!spotlight.ok) return refused(orgId, account, spotlight.error, settle);
  return settle('processing', null, { external_id: spotlight.value.spotlightId });
}

const prepared = (options: SnapchatOptions, words: string): Prepared => ({
  words,
  keep: { snapchat: options },
  send: (step) => post(step, options, words, Date.now),
});

/** The words a snap goes with: a Spotlight's description and hashtags; a Story takes none. */
const wordsOf = (options: SnapchatOptions): string => (options.kind === 'spotlight' ? withHashtags(options.description, options.hashtags) : '');

/** A Spotlight in Snap's review: written up once it is live, failed once it is rejected, its reason in the server's log. */
async function advanceSpotlight({ orgId, account, item, now }: AdvanceStep): Promise<void> {
  const spotlightId = item.external_id;
  if (!spotlightId) return;
  const state = await spotlightState({ token: account.token, profileId: account.externalId, spotlightId });
  if (!state.ok) return unread(orgId, account, state.error, `Spotlight ${spotlightId} could not be read from Snapchat`);
  if (state.value === 'live') {
    await settlePublication(orgId, item.id, { status: 'published', published_at: iso(now) });
  } else if (state.value === 'rejected') {
    console.error(`[publishing] Snapchat rejected Spotlight ${spotlightId} in its review`);
    await settlePublication(orgId, item.id, { status: 'failed', error: 'pub.err.rejected' });
  }
}

export const snapchatChannel: PublishingChannel = {
  holds: 'control-plane',
  prepare: (delivery, clip) => {
    const options = delivery.snapchat;
    if (!options) return 'pub.err.noOptions';
    if (!fitsSnap(clip.seconds)) return 'pub.err.snapchatLength';
    return prepared(options, wordsOf(options));
  },
  restore: (kept, words) => {
    const options = keptUnder(kept, 'snapchat', snapchatOptionsSchema);
    return options ? prepared(options, words) : null;
  },
  readyToAsk: (item, now) => item.external_id !== null && restedFor(item.updated_at, REVIEW_ASK_MS, now),
  advance: advanceSpotlight,
};
