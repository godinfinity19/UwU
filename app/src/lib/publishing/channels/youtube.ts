import 'server-only';

import { deleteYouTubeVideo, uploadYouTubeVideo, youtubeLink, youtubeProgress } from '@/lib/youtube/videos';

import type { YouTubeOptions } from '../options/types';
import { settlePublication } from '../publications';

import { iso, notTakenDown, ONCE_A_MINUTE_MS, openClip, refused, restedFor, unread } from './shared';
import type { AdvanceStep, PublishingChannel, PublishOutcome, SendStep } from './types';

/**
 * ── A clip as a YouTube video (ADR-118) ──────────────────────────────────────
 *
 * Uploaded with what was chosen (`lib/youtube/videos.ts`); a vertical clip of 3 minutes or less shows as a Short by
 * itself. A video for later is uploaded now and held by YouTube (`status.publishAt`), which publishes it as public at
 * its time: a scheduled video is never sent with another visibility, so it never goes out as something the person
 * did not choose. Its processing is asked about once a minute, since every read spends the project's daily quota.
 */

/** The clip uploaded with what was chosen; YouTube processes it, then publishes it or holds it for its time. */
async function upload({ orgId, account, clip, settle }: SendStep, options: YouTubeOptions, at: number | null): Promise<PublishOutcome> {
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
      publishAt: at === null ? null : iso(at),
      madeForKids: options.madeForKids,
      syntheticMedia: options.syntheticMedia,
    },
  });
  if (!sent.ok) return refused(orgId, account, sent.error, settle);
  return settle('processing', null, { external_id: sent.value.videoId });
}

/** A video YouTube holds: kept waiting once processed for its time, written up once it is published, failed when YouTube kept none. */
async function advanceVideo({ orgId, account, item, now }: AdvanceStep): Promise<void> {
  const videoId = item.external_id;
  if (!videoId) return;
  const progress = await youtubeProgress(videoId, account.token);
  if (!progress.ok) return unread(orgId, account, progress.error, `video ${videoId} could not be read from YouTube`);
  const { state, reason } = progress.value;
  if (state === 'published') {
    await settlePublication(orgId, item.id, { status: 'published', permalink: youtubeLink(videoId), published_at: iso(now) });
  } else if (state === 'scheduled' && item.status !== 'scheduled') {
    await settlePublication(orgId, item.id, { status: 'scheduled', error: null });
  } else if (state === 'failed') {
    // YouTube's own words go to the server's log; the page reads ours (ADR-108)
    console.error(`[publishing] YouTube did not keep video ${videoId}: ${reason ?? 'it gave no reason'}`);
    await settlePublication(orgId, item.id, { status: 'failed', error: 'pub.err.rejected' });
  }
}

export const youtubeChannel: PublishingChannel = {
  holds: 'platform',
  prepare: (delivery) => {
    const options = delivery.youtube;
    if (!options) return 'pub.err.noOptions';
    // YouTube publishes a scheduled video as public at its time, whatever it was sent with
    if (delivery.when.mode === 'schedule' && options.privacy !== 'public') return 'pub.err.youtubeScheduled';
    return { words: options.description, keep: { youtube: options }, send: (step, at) => upload(step, options, at) };
  },
  readyToAsk: (item, now) => item.external_id !== null && restedFor(item.updated_at, ONCE_A_MINUTE_MS, now),
  advance: advanceVideo,
  takeDown: async (account, externalId) => {
    const taken = await deleteYouTubeVideo(externalId, account.token);
    return taken.ok ? null : notTakenDown(account, externalId, taken.error);
  },
};
