import 'server-only';

import type { Locale } from '@/lib/i18n';
import type { MessageKey } from '@/lib/messages';
import { listYouTubeCategories } from '@/lib/youtube/categories';
import { listYouTubeLanguages } from '@/lib/youtube/languages';
import { setYouTubeThumbnail, uploadYouTubeVideo, youtubeLink, youtubeProgress, type YouTubeVideoFields } from '@/lib/youtube/videos';

import { markExpired, type ReachableAccount } from '../accounts';
import { imageTypeOf } from '../images';
import { dropKeptCover, readKeptCover } from '../kept-covers';
import { withHashtags } from '../options/compose';
import { youtubeOptionsSchema } from '../options/schema';
import type { YouTubeCategory, YouTubeLanguage, YouTubeOptions } from '../options/types';
import { platformErrorKey, platformLogLine, type PlatformError } from '../platform-error';
import { settlePublication } from '../publications';

import { iso, keptUnder, ONCE_A_MINUTE_MS, openClip, optionalCover, refused, restedFor, unread } from './shared';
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
  if (!bytes) {
    const outcome = await settle('failed', 'pub.err.clip');
    await dropKeptCover(orgId, publicationId);
    return outcome;
  }
  const sent = await uploadYouTubeVideo({ token: account.token, clip: bytes, fields: fieldsOf(options) });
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

/** What YouTube offers a video of an account: the categories it can be put in, and the languages its words can be in. */
export type YouTubeChoices = { readonly categories: readonly YouTubeCategory[]; readonly languages: readonly YouTubeLanguage[] };

/** Our word for why YouTube's lists could not be read; YouTube's own goes to the server's log, and an ended sign-in marks the account. */
async function unreadChoices(orgId: string, account: ReachableAccount, error: PlatformError): Promise<MessageKey> {
  if (error.kind === 'expired') await markExpired(orgId, account.id, error.detail);
  else console.error(`[publishing] what YouTube offers an account could not be read: ${platformLogLine(error)}`);
  return platformErrorKey(error);
}

/**
 * What YouTube offers a video of this account, for the publish window as it opens: the categories (ADR-153) and the
 * languages (ADR-155), both named by YouTube in the reader's language and asked for together, a unit of the project's
 * daily quota each. A window that has one list and not the other would offer half of what it shows, so either that
 * could not be read leaves both unread.
 */
export async function choicesOf(orgId: string, account: ReachableAccount, language: Locale): Promise<YouTubeChoices | MessageKey> {
  const [categories, languages] = await Promise.all([listYouTubeCategories(account.token, language), listYouTubeLanguages(account.token, language)]);
  if (!categories.ok) return unreadChoices(orgId, account, categories.error);
  if (!languages.ok) return unreadChoices(orgId, account, languages.error);
  return { categories: categories.value, languages: languages.value };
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
