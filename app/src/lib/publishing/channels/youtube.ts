import 'server-only';

import { setYouTubeThumbnail, uploadYouTubeVideo, youtubeLink, youtubeProgress } from '@/lib/youtube/videos';

import { imageTypeOf } from '../images';
import { dropKeptCover, readKeptCover } from '../kept-covers';
import { youtubeOptionsSchema } from '../options/schema';
import type { YouTubeOptions } from '../options/types';
import { platformLogLine } from '../platform-error';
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
async function upload({ orgId, account, clip, publicationId, settle }: SendStep, options: YouTubeOptions): Promise<PublishOutcome> {
  const bytes = await openClip(clip);
  if (!bytes) {
    const outcome = await settle('failed', 'pub.err.clip');
    await dropKeptCover(orgId, publicationId);
    return outcome;
  }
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
  if (!sent.ok) {
    const outcome = await refused(orgId, account, sent.error, settle);
    await dropKeptCover(orgId, publicationId);
    return outcome;
  }
  return settle('processing', null, { external_id: sent.value.videoId });
}

/**
 * The cover kept for a processed video, set as its thumbnail (ADR-151). A thumbnail YouTube would not take leaves the
 * frame YouTube chose, never the video unpublished: the log says why, and the cover is let go either way.
 */
async function setKeptThumbnail(orgId: string, publicationId: string, videoId: string, token: string): Promise<void> {
  const cover = await readKeptCover(orgId, publicationId);
  const type = cover ? imageTypeOf(cover) : null;
  if (!cover || !type) return;
  const set = await setYouTubeThumbnail(videoId, token, cover, type);
  if (!set.ok) console.error(`[publishing] YouTube did not take the thumbnail of video ${videoId}: ${platformLogLine(set.error)}`);
}

/** A video on YouTube: written up once it is published, failed when YouTube kept none. */
async function advanceVideo({ orgId, account, item, now }: AdvanceStep): Promise<void> {
  const videoId = item.external_id;
  if (!videoId) return;
  const progress = await youtubeProgress(videoId, account.token);
  if (!progress.ok) return unread(orgId, account, progress.error, `video ${videoId} could not be read from YouTube`);
  const { state, reason } = progress.value;
  if (state === 'published') {
    // YouTube takes a Short's thumbnail once the video is processed: now, and before the row says it is up
    await setKeptThumbnail(orgId, item.id, videoId, account.token);
    await settlePublication(orgId, item.id, { status: 'published', permalink: youtubeLink(videoId), published_at: iso(now) });
    await dropKeptCover(orgId, item.id);
  } else if (state === 'failed') {
    // YouTube's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] YouTube did not keep video ${videoId}: ${reason ?? 'it gave no reason'}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: 'pub.err.rejected' });
    await dropKeptCover(orgId, item.id);
  }
}

/** What a video is sent with: its description is the words the publication keeps, and its thumbnail a kept cover. */
const prepared = (options: YouTubeOptions, cover: Uint8Array | null = null): Prepared => ({
  words: options.description,
  keep: { youtube: options },
  cover,
  send: (step) => upload(step, options),
});

export const youtubeChannel: PublishingChannel = {
  holds: 'control-plane',
  prepare: (delivery) => (delivery.youtube ? prepared(delivery.youtube, delivery.covers.youtube ?? null) : 'pub.err.noOptions'),
  restore: (kept) => {
    const options = keptUnder(kept, 'youtube', youtubeOptionsSchema);
    return options ? prepared(options) : null;
  },
  readyToAsk: (item, now) => item.external_id !== null && restedFor(item.updated_at, ONCE_A_MINUTE_MS, now),
  advance: advanceVideo,
};
