import 'server-only';

import type { Locale } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { readYouTubeLists, type YouTubeLists } from '@/lib/youtube/lists';
import { setYouTubeThumbnail, uploadYouTubeVideo, youtubeLink, youtubeProgress, type YouTubeVideoFields } from '@/lib/youtube/videos';

import type { ReachableAccount } from '../accounts';
import { imageTypeOf } from '../images';
import { dropKeptCover, readKeptCover } from '../kept-covers';
import { withHashtags } from '../options/compose';
import { youtubeOptionsSchema } from '../options/schema';
import type { YouTubeOptions } from '../options/types';
import { platformLogLine } from '../platform-error';
import { settlePublication } from '../publications';

import { ended, factsUnread, iso, keptUnder, ONCE_A_MINUTE_MS, openClip, optionalCover, refused, refusedInProcessing, restedFor, tellCoverLost, unread } from './shared';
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

/** A video's description as it is sent: its words, then the hashtags they do not already hold (ADR-153). */
const youtubeWords = (options: YouTubeOptions): string => withHashtags(options.description, options.hashtags);

/**
 * What was chosen, as the upload takes it: the hashtags go after the description in every language it is written in,
 * so a viewer reading another language finds them too (ADR-155).
 */
const fieldsOf = (options: YouTubeOptions): YouTubeVideoFields => ({
  title: options.title,
  description: youtubeWords(options),
  tags: options.tags,
  privacy: options.privacy,
  madeForKids: options.madeForKids,
  syntheticMedia: options.syntheticMedia,
  category: options.category,
  license: options.license,
  paidPromotion: options.paidPromotion,
  notifySubscribers: options.notifySubscribers,
  language: options.language,
  translations: options.translations.map((translation) => ({ ...translation, description: withHashtags(translation.description, options.hashtags) })),
});

/** The clip uploaded with what was chosen; YouTube processes it, then it is up. */
async function upload({ orgId, account, clip, publicationId, settle }: SendStep, options: YouTubeOptions): Promise<PublishOutcome> {
  const bytes = await openClip(clip);
  if (!bytes) return ended(orgId, publicationId, settle('failed', 'pub.err.clip'));
  const sent = await uploadYouTubeVideo({ token: account.token, clip: bytes, reopen: () => openClip(clip), fields: fieldsOf(options) });
  if (!sent.ok) return ended(orgId, publicationId, refused(orgId, account, sent.error, settle));
  return settle('processing', null, { external_id: sent.value.videoId });
}

/**
 * The cover kept for a processed video, set as its thumbnail (ADR-151). A thumbnail YouTube would not take leaves the
 * frame YouTube chose, never the video unpublished: that is told, and the cover is let go either way.
 */
async function setKeptThumbnail({ orgId, account, item }: AdvanceStep, videoId: string): Promise<void> {
  const cover = await readKeptCover(orgId, item.id);
  const type = cover ? imageTypeOf(cover) : null;
  if (!cover || !type) return;
  const set = await setYouTubeThumbnail(videoId, account.token, cover, type);
  if (!set.ok) tellCoverLost(account, set.error.kind, `YouTube did not take the thumbnail of video ${videoId}: ${platformLogLine(set.error)}`);
}

/** A video on YouTube: written up once it is published, failed when YouTube kept none. */
async function advanceVideo(step: AdvanceStep): Promise<void> {
  const { orgId, account, item, now } = step;
  const videoId = item.external_id;
  if (!videoId) return;
  const progress = await youtubeProgress(videoId, account.token);
  if (!progress.ok) return unread(orgId, account, progress.error, `video ${videoId} could not be read from YouTube`);
  const { state, reason } = progress.value;
  if (state === 'published') {
    // YouTube takes a Short's thumbnail once the video is processed: now, and before the row says it is up
    await setKeptThumbnail(step, videoId);
    await settlePublication(orgId, item.id, { status: 'published', permalink: youtubeLink(videoId), published_at: iso(now) });
    await dropKeptCover(orgId, item.id);
  } else if (state === 'failed') {
    await refusedInProcessing({ orgId, account, item }, `YouTube did not keep video ${videoId}: ${reason ?? 'it gave no reason'}`);
    await dropKeptCover(orgId, item.id);
  }
}

/**
 * What YouTube offers a video of this account, for the publish window as it opens: the categories (ADR-153) and the
 * languages (ADR-155), named by YouTube in the reader's language, kept a day for every channel (ADR-157). Read with
 * this account's token when nothing is kept, so a sign-in that ended is still marked here; when the lists are kept,
 * it is found at the account's next call instead (its upload, or the identity read of `lib/publishing/identity.ts`).
 */
export async function choicesOf(orgId: string, account: ReachableAccount, language: Locale): Promise<YouTubeLists | MessageKey> {
  const lists = await readYouTubeLists(account.token, language);
  return lists.ok ? lists.value : factsUnread(orgId, account, lists.error, 'what YouTube offers a video');
}

/** What a video is sent with: its description is the words the publication keeps, and its thumbnail a kept cover. */
const prepared = (options: YouTubeOptions, cover: Uint8Array | null = null): Prepared => ({
  words: youtubeWords(options),
  keep: { youtube: options },
  cover: optionalCover(cover),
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
