import 'server-only';

import { publishPageStory, startInstagramStory, STORY_VIDEO_SECONDS } from '@/lib/meta/stories';

import { storyOptionsSchema } from '../options/schema';
import type { StoryDelivery, StoryOptions } from '../options/types';

import { facebookChannel } from './facebook';
import { instagramChannel, logRefusals } from './instagram';
import { keptUnder, metaAuthFor, openClip, refused } from './shared';
import type { Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A stories run's clip as a story, on a Facebook Page or on Instagram (StoryX) ──
 *
 * A stories run's clips go out as stories and never as Reels: the owner's word (2026-11-27) is that a story is
 * shared as a Reel only through Meta's own switch, which Meta's API does not offer, so no second Reel is made. Neither
 * API schedules a story, so one for later waits with the control plane and is sent at its time. Once sent, a Page
 * story's video is asked about as a Page Reel's is (its `status`), and an Instagram story's container as a Reel's.
 * A story's options are kept under STORY_KEPT, which is how its row is known to be a story when it is read again.
 */

/** The name a story's options are kept under on its publication. */
export const STORY_KEPT = 'story';

/** Whether a clip's length is one a story takes on both platforms; a clip whose length the run did not report is not sent. */
const fitsStory = (seconds: number | null): boolean =>
  seconds !== null && seconds >= STORY_VIDEO_SECONDS.min && seconds <= STORY_VIDEO_SECONDS.max;

type Send = (step: SendStep, options: StoryOptions) => Promise<PublishOutcome>;

/** A platform's story channel: its own send, and the asking of the platform's Reel channel. */
function storyChannel(
  chosen: (stories: StoryDelivery) => StoryOptions | null,
  send: Send,
  asking: Pick<PublishingChannel, 'readyToAsk' | 'advance'>,
): PublishingChannel {
  const prepared = (options: StoryOptions): Prepared => ({ words: '', keep: { [STORY_KEPT]: options }, send: (step) => send(step, options) });
  return {
    holds: 'control-plane',
    prepare: (delivery, clip) => {
      const options = delivery.stories ? chosen(delivery.stories) : null;
      if (!options) return 'pub.err.noOptions';
      if (!fitsStory(clip.seconds)) return 'pub.err.length';
      return prepared(options);
    },
    restore: (kept) => {
      const options = keptUnder(kept, STORY_KEPT, storyOptionsSchema);
      return options ? prepared(options) : null;
    },
    readyToAsk: asking.readyToAsk,
    advance: asking.advance,
  };
}

/** A Page story: its video, once up, is asked about as a Page Reel's. */
async function sendPageStory({ orgId, account, clip, settle }: SendStep, options: StoryOptions): Promise<PublishOutcome> {
  const auth = metaAuthFor(account);
  if (!auth) return settle('failed', 'pub.err.notSetUp');
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  const sent = await publishPageStory({ pageId: account.externalId, auth, clip: bytes, aiLabel: options.aiLabel });
  if (!sent.ok) return refused(orgId, account, sent.error, settle);
  return settle('processing', null, { external_id: sent.value.videoId });
}

/** An Instagram story's container, made and sent; publishing it follows once Meta has processed it. */
async function sendInstagramStory({ orgId, account, clip, settle }: SendStep, options: StoryOptions): Promise<PublishOutcome> {
  const auth = metaAuthFor(account);
  if (!auth) return settle('failed', 'pub.err.notSetUp');
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  const sent = await startInstagramStory({ instagramId: account.externalId, auth, clip: bytes, reopen: () => openClip(clip), aiLabel: options.aiLabel });
  if (!sent.ok) return refused(orgId, account, sent.error, settle);
  logRefusals(sent.value);
  return settle('processing', null, { container_id: sent.value.containerId });
}

export const facebookStoryChannel = storyChannel((stories) => stories.facebook, sendPageStory, facebookChannel);
export const instagramStoryChannel = storyChannel((stories) => stories.instagram, sendInstagramStory, instagramChannel);
