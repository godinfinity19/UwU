import 'server-only';

import { uploadYouTubeVideo, youtubeLink, youtubeProgress } from '@/lib/youtube/videos';

import { youtubeOptionsSchema } from '../options/schema';
import type { YouTubeOptions } from '../options/types';
import { settlePublication } from '../publications';

import { iso, keptUnder, ONCE_A_MINUTE_MS, openClip, refused, restedFor, unread } from './shared';
import type { AdvanceStep, Prepared, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip as a YouTube video (ADR-118, ADR-129) ─────────────────────────────
 *
 * Uploaded with what was chosen (`lib/youtube/videos.ts`); a vertical clip of 3 minutes or less shows as a Short by
 * itself. A video for later is held by the control plane and uploaded at its time by the scheduler, with the
 * visibility the person chose (ADR-129): the sign-in asks for `youtube.upload` and `youtube.readonly` only, and
 * neither lets us call `videos.delete`, so a video YouTube held for later could not be called off from here
 * (BUG-38). Its processing is asked about once a minute, since every read spends the project's daily quota.
 */

/** The clip uploaded with what was chosen; YouTube processes it, then it is up. */
async function upload({ orgId, account, clip, settle }: SendStep, options: YouTubeOptions): Promise<PublishOutcome> {
  const bytes = await openClip(clip);
  if (!bytes) return settle('failed', 'pub.err.clip');
  const sent = await uploadYouTubeVideo({
    token: account.token,
    clip: bytes,
    fields: {
      title: options.title,
      description: options.description,
      tags: options.tags,
      privacy: options.privacy,
      madeForKids: options.madeForKids,
      syntheticMedia: options.syntheticMedia,
    },
  });
  if (!sent.ok) return refused(orgId, account, sent.error, settle);
  return settle('processing', null, { external_id: sent.value.videoId });
}

/** A video on YouTube: written up once it is published, failed when YouTube kept none. */
async function advanceVideo({ orgId, account, item, now }: AdvanceStep): Promise<void> {
  const videoId = item.external_id;
  if (!videoId) return;
  const progress = await youtubeProgress(videoId, account.token);
  if (!progress.ok) return unread(orgId, account, progress.error, `video ${videoId} could not be read from YouTube`);
  const { state, reason } = progress.value;
  if (state === 'published') {
    await settlePublication(orgId, item.id, { status: 'published', permalink: youtubeLink(videoId), published_at: iso(now) });
  } else if (state === 'failed') {
    // YouTube's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] YouTube did not keep video ${videoId}: ${reason ?? 'it gave no reason'}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: 'pub.err.rejected' });
  }
}

/** What a video is sent with: its description is the words the publication keeps. */
const prepared = (options: YouTubeOptions): Prepared => ({
  words: options.description,
  keep: { youtube: options },
  send: (step) => upload(step, options),
});

export const youtubeChannel: PublishingChannel = {
  holds: 'control-plane',
  prepare: (delivery) => (delivery.youtube ? prepared(delivery.youtube) : 'pub.err.noOptions'),
  restore: (kept) => {
    const options = keptUnder(kept, 'youtube', youtubeOptionsSchema);
    return options ? prepared(options) : null;
  },
  readyToAsk: (item, now) => item.external_id !== null && restedFor(item.updated_at, ONCE_A_MINUTE_MS, now),
  advance: advanceVideo,
};
