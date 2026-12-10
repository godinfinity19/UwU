import type {
  FacebookOptions,
  InstagramOptions,
  PinterestOptions,
  SnapchatOptions,
  TikTokOptions,
  VimeoOptions,
  XOptions,
  YouTubeOptions,
} from './types';

/**
 * ── Each platform's options before anything is chosen (ADR-117…ADR-121, ADR-136) ──
 *
 * One source for the publish window, which starts a person's draft from them, and for the pipeline, which composes a
 * clip's request from them with the writer's words laid in (`lib/automation/compose-clip.ts`): the two cannot start a
 * post differently. Pure and client-safe.
 */

export function defaultFacebook(): FacebookOptions {
  return { title: '', description: '', hashtags: [], countries: [], minAge: null, aiLabel: false, draft: false, cover: false, abTest: null };
}

export function defaultInstagram(): InstagramOptions {
  return { caption: '', hashtags: [], shareToFeed: true, collaborators: [], peopleTags: [], coverAtMs: null, audioName: '', trial: 'off', aiLabel: false };
}

/** A video as YouTube's own upload starts one: public, the channel's default category, the standard licence, subscribers told. */
export function defaultYouTube(): YouTubeOptions {
  return {
    title: '',
    description: '',
    tags: [],
    privacy: 'public',
    madeForKids: false,
    syntheticMedia: false,
    hashtags: [],
    category: null,
    license: 'youtube',
    paidPromotion: false,
    notifySubscribers: true,
    language: null,
    translations: [],
  };
}

/** A Pin with no words yet, no board chosen, and no AI mark. */
export function defaultPinterest(): PinterestOptions {
  return { title: '', description: '', hashtags: [], link: '', altText: '', aiModified: false, boards: {} };
}

/** A Vimeo video with no words yet: public, open to comments, and under no licence, as Vimeo's own upload starts. */
export function defaultVimeo(): VimeoOptions {
  return { name: '', description: '', view: 'anybody', comments: 'anybody', license: null, coverAtMs: null };
}

/** A post anyone may reply to, with neither disclosure. */
export function defaultX(): XOptions {
  return { text: '', hashtags: [], replySettings: 'everyone', aiLabel: false, partnership: false };
}

/** A Spotlight in the person's own language, a Story's day if they switch to one, and no link. */
export function defaultSnapchat(locale: 'en' | 'ar'): SnapchatOptions {
  return { kind: 'spotlight', description: '', hashtags: [], locale: locale === 'ar' ? 'ar_AE' : 'en_US', storyDays: 1, link: '' };
}

/**
 * A TikTok post before the person chooses anything, as TikTok's content sharing guidelines ask: no visibility, every
 * interaction off, no disclosure.
 */
export function defaultTikTokOptions(): TikTokOptions {
  return {
    caption: '',
    hashtags: [],
    privacy: null,
    allowComments: false,
    allowDuet: false,
    allowStitch: false,
    coverAtMs: null,
    brandContent: false,
    brandOrganic: false,
    aiLabel: false,
    draft: false,
  };
}

/** A draft for the creator's inbox as it is sent (ADR-126): the file alone, nothing typed for a post going with it. */
export const TIKTOK_INBOX_DRAFT: TikTokOptions = { ...defaultTikTokOptions(), draft: true };
