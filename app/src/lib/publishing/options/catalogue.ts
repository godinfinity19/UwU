import type { SocialPlatformId } from '@/lib/publishing/platforms';

/**
 * ── What a person sets when a clip is published, platform by platform ───────
 *
 * The owner's order of 2026-11-17: each platform's own fields in the publish window, every one of them, and the
 * platforms not built yet shown with theirs, locked (ADR-117). Read from each platform's own pages
 * (`docs/research/publish-options-by-platform.md`):
 *   · `built`: the window offers it and the server sends it;
 *   · `soon`: the platform's API has it and the product does not yet;
 *   · `not-in-api`: the platform's own app has it and its API does not, so no product can set it. Said plainly,
 *     never drawn as a control that does nothing.
 * A platform that is not built (`lib/publishing/platforms.ts`) has no `built` field; `catalogue.test.ts` holds
 * that. Client-safe and copy-free: the window turns an id into words (`pub.field.<id>` in `lib/messages.ts`, drawn
 * by `FieldChips` in `workflows/publish/fields.tsx`).
 */

export const PUBLISH_FIELD_IDS = [
  'title',
  'caption',
  'hashtags',
  'tags',
  'cover',
  'captions',
  'translations',
  'audience',
  'privacy',
  'schedule',
  'draft',
  'abtest',
  'trial',
  'collaborators',
  'peopleTags',
  'location',
  'aiLabel',
  'partnership',
  'comments',
  'replies',
  'shareToFeed',
  'audioName',
  'earnings',
  'madeForKids',
  'category',
  'license',
  'playlist',
  'board',
  'link',
  'topic',
  'notify',
] as const;
export type PublishFieldId = (typeof PUBLISH_FIELD_IDS)[number];

export type FieldState = 'built' | 'soon' | 'not-in-api';
export type PublishField = { readonly id: PublishFieldId; readonly state: FieldState };

const built = (id: PublishFieldId): PublishField => ({ id, state: 'built' });
const soon = (id: PublishFieldId): PublishField => ({ id, state: 'soon' });
const absent = (id: PublishFieldId): PublishField => ({ id, state: 'not-in-api' });

export const PUBLISH_FIELDS: Readonly<Record<SocialPlatformId, readonly PublishField[]>> = {
  // the Reels guide and reference, Video Thumbnails, the A/B Testing API
  facebook: [
    built('title'),
    built('caption'),
    built('hashtags'),
    built('cover'),
    built('audience'),
    built('schedule'),
    built('draft'),
    built('abtest'),
    built('aiLabel'),
    // a caption file per language, once the clip's own words reach the dashboard and a model translates them
    soon('captions'),
    soon('translations'),
    // a place is a Page found through the Pages Search API; a collaborator is invited by a Page's id
    soon('location'),
    soon('collaborators'),
    absent('tags'),
    absent('earnings'),
  ],
  // the IG User Media reference
  instagram: [
    built('caption'),
    built('hashtags'),
    built('cover'),
    built('shareToFeed'),
    built('collaborators'),
    built('peopleTags'),
    built('audioName'),
    built('trial'),
    built('aiLabel'),
    // Instagram's API schedules nothing: the control plane publishes at the time (ADR-117)
    built('schedule'),
    soon('location'),
    soon('partnership'),
    absent('captions'),
    absent('privacy'),
    absent('earnings'),
  ],
  // the Content Posting API (Direct Post, ADR-118): the creator's own privacy list with no default, interactions off
  // until turned on, the commercial disclosure; TikTok schedules nothing, so the control plane publishes at the time
  tiktok: [
    built('caption'),
    built('hashtags'),
    built('cover'),
    built('privacy'),
    built('comments'),
    built('aiLabel'),
    built('partnership'),
    built('schedule'),
    // the upload mode (`video.upload`, ADR-126): the file left in the creator's inbox, finished and posted in TikTok
    built('draft'),
    absent('earnings'),
  ],
  // the Data API's videos resource (ADR-118); thumbnails, captions, localizations and playlists are their own calls
  youtube: [
    built('title'),
    built('caption'),
    built('tags'),
    built('privacy'),
    built('schedule'),
    built('madeForKids'),
    built('aiLabel'),
    // ADR-153, all in the upload's own request: hashtags added to the description, where YouTube reads them; a category
    // from `videoCategories.list`; the licence; paid product placement; whether subscribers are told
    built('hashtags'),
    built('category'),
    built('license'),
    built('partnership'),
    built('notify'),
    // a custom thumbnail, set once YouTube has processed the video (`thumbnails.set`, ADR-151); a channel YouTube has
    // not let set one keeps the frame YouTube chose
    built('cover'),
    // a title and description per language (`localizations`, ADR-155), typed by the person; the language of the video's
    // own words with them (`snippet.defaultLanguage`), which YouTube asks for first
    built('translations'),
    // caption files (`captions.insert`) and playlists (`playlistItems.insert`) need a scope the sign-in does not ask for,
    // and a new scope is Google's verification again (ADR-153)
    soon('captions'),
    soon('playlist'),
    absent('earnings'),
  ],
  // POST /2/tweets (ADR-120): the words, who may reply, the two disclosures; X schedules nothing, so the control
  // plane posts at the time
  x: [
    built('caption'),
    built('hashtags'),
    built('replies'),
    built('aiLabel'),
    built('partnership'),
    built('schedule'),
    // the accounts tagged in a video (`media.tagged_user_ids`) are ids, each read from its handle first
    soon('peopleTags'),
    // a post takes a place's id, and the API v2 has no way to find one
    absent('location'),
    // a video takes no cover through the API
    absent('cover'),
  ],
  // the Posts and Videos APIs
  linkedin: [soon('title'), soon('caption'), soon('hashtags'), soon('cover'), soon('captions'), soon('privacy'), soon('comments'), soon('schedule')],
  // the Public Profile API (ADR-119): a Spotlight or a Story, its words, a link; Snap schedules nothing, so the
  // control plane publishes at the time
  snapchat: [
    built('caption'),
    built('hashtags'),
    built('link'),
    built('schedule'),
    // its `captions` draw one fixed line of text on the snap, not subtitles timed to the words; the clip carries its own
    absent('captions'),
    absent('cover'),
  ],
  // video Pins (API v5, ADR-121): Pinterest's API schedules nothing, so the control plane holds a Pin for later and
  // keeps its cover until its time (ADR-156)
  pinterest: [built('title'), built('caption'), built('hashtags'), built('board'), built('link'), built('cover'), built('aiLabel'), built('schedule')],
  // the Threads publishing API
  threads: [soon('caption'), soon('topic'), soon('replies'), soon('location'), soon('aiLabel'), soon('schedule')],
  // `POST /me/videos` with the video's fields (ADR-136): name, description, privacy.view, privacy.comments, license;
  // Vimeo schedules nothing through the API, so the control plane publishes at the time; a thumbnail and a text track
  // are calls of their own (its thumbnail and text track upload guides), to come
  vimeo: [built('title'), built('caption'), built('privacy'), built('comments'), built('license'), built('schedule'), built('cover'), soon('captions')],
  // API v2's video fields: title, description, tags, hashtags, category, visibility, is_for_kids, is_ai_altered
  dailymotion: [
    soon('title'),
    soon('caption'),
    soon('tags'),
    soon('hashtags'),
    soon('category'),
    soon('privacy'),
    soon('madeForKids'),
    soon('aiLabel'),
    soon('schedule'),
  ],
  // /api/submit: a title, a text or a link, one community per post (never the same post across communities)
  reddit: [soon('title'), soon('caption'), soon('link'), soon('schedule')],
  // the Simple Upload API: title, description, licence type, an optional thumbnail and captions
  rumble: [soon('title'), soon('caption'), soon('license'), soon('cover'), soon('captions'), soon('schedule')],
};

/** Whether the window offers a field on a platform now. */
export function offers(platform: SocialPlatformId, field: PublishFieldId): boolean {
  return PUBLISH_FIELDS[platform].some((entry) => entry.id === field && entry.state === 'built');
}
