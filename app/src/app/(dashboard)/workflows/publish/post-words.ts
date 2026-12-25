import type { FacebookOptions, InstagramOptions, PinterestOptions, SnapchatOptions, VimeoOptions, XOptions, YouTubeOptions } from '@/lib/publishing/options/types';
import type { PublishingPlatform } from '@/types/db';

import type { TikTokDraft } from '@/lib/publishing/draft';

/**
 * ── The words a post is shown with, on each platform (ADR-122) ───────────────
 *
 * One answer for the window's preview and its last step: the line a viewer reads first on each platform, and the
 * hashtags that go with it. A Facebook Reel and a Pin lead with their title when they have one; a Story and a TikTok
 * draft carry no words (a draft's are written in TikTok); YouTube and Vimeo show a video's title, and YouTube's tags
 * are for search, never shown. Pure and client-safe, typed over every platform an account can be kept for: a new one
 * does not compile without its own.
 */

export type PostDrafts = {
  readonly facebook: FacebookOptions;
  readonly instagram: InstagramOptions;
  readonly youtube: YouTubeOptions;
  readonly tiktok: TikTokDraft;
  readonly snapchat: SnapchatOptions;
  readonly x: XOptions;
  readonly pinterest: PinterestOptions;
  readonly vimeo: VimeoOptions;
};

export type PostWords = { readonly words: string; readonly tags: readonly string[] };

const NONE: readonly string[] = [];

const WORDS: { readonly [P in PublishingPlatform]: (drafts: PostDrafts) => PostWords } = {
  facebook: ({ facebook }) => ({ words: facebook.title || facebook.description, tags: facebook.hashtags }),
  instagram: ({ instagram }) => ({ words: instagram.caption, tags: instagram.hashtags }),
  youtube: ({ youtube }) => ({ words: youtube.title, tags: NONE }),
  tiktok: ({ tiktok }) => (tiktok.draft ? { words: '', tags: NONE } : { words: tiktok.caption, tags: tiktok.hashtags }),
  snapchat: ({ snapchat }) => (snapchat.kind === 'spotlight' ? { words: snapchat.description, tags: snapchat.hashtags } : { words: '', tags: NONE }),
  x: ({ x }) => ({ words: x.text, tags: x.hashtags }),
  pinterest: ({ pinterest }) => ({ words: pinterest.title || pinterest.description, tags: pinterest.hashtags }),
  vimeo: ({ vimeo }) => ({ words: vimeo.name, tags: NONE }),
};

export function postWords(platform: PublishingPlatform, drafts: PostDrafts): PostWords {
  return WORDS[platform](drafts);
}
