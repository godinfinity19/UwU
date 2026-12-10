import type {
  FacebookOptions,
  InstagramOptions,
  PinterestOptions,
  SnapchatOptions,
  TikTokOptions,
  VimeoOptions,
  XOptions,
  YouTubeOptions,
} from '@/lib/publishing/options/types';
import type { PublishingPlatform } from '@/types/db';

import type { WrittenWords } from './words';

/**
 * ── The editor's words, laid into each platform's own fields (ADR-137) ───────
 *
 * The one place that knows which field of a platform's options a title, a body and tags are: the publish window
 * fills a person's draft through it and the automation builds a publication through it, so the two cannot disagree.
 * Only the words are touched: who sees a post, its cover and its disclosures stay whatever they were. Typed over
 * every platform an account can be kept for: a new one does not compile without its own. Pure and client-safe.
 */

export type OptionsOf = {
  readonly facebook: FacebookOptions;
  readonly instagram: InstagramOptions;
  readonly youtube: YouTubeOptions;
  readonly tiktok: TikTokOptions;
  readonly snapchat: SnapchatOptions;
  readonly x: XOptions;
  readonly pinterest: PinterestOptions;
  readonly vimeo: VimeoOptions;
};

const FIELDS: { readonly [P in PublishingPlatform]: (words: WrittenWords) => Partial<OptionsOf[P]> } = {
  facebook: (words) => ({ title: words.title ?? '', description: words.text, hashtags: words.tags }),
  instagram: (words) => ({ caption: words.text, hashtags: words.tags }),
  youtube: (words) => ({ title: words.title ?? '', description: words.text, tags: words.tags }),
  tiktok: (words) => ({ caption: words.text, hashtags: words.tags }),
  snapchat: (words) => ({ description: words.text, hashtags: words.tags }),
  x: (words) => ({ text: words.text, hashtags: words.tags }),
  pinterest: (words) => ({ title: words.title ?? '', description: words.text, hashtags: words.tags, ...(words.alt ? { altText: words.alt } : {}) }),
  vimeo: (words) => ({ name: words.title ?? '', description: words.text }),
};

/** A platform's options with the editor's words in their fields, everything else as it was. */
export function withWords<P extends PublishingPlatform, O extends OptionsOf[P]>(platform: P, options: O, words: WrittenWords): O {
  return { ...options, ...FIELDS[platform](words) };
}

/**
 * A YouTube video's title and description in one of its other languages (ADR-155), as the editor wrote them in that
 * language: only that language's words change, as `FIELDS.youtube` lays a title and a body, and a language removed
 * while the editor wrote is not brought back.
 */
export function withTranslation(options: YouTubeOptions, language: string, words: WrittenWords): YouTubeOptions {
  return {
    ...options,
    translations: options.translations.map((held) => (held.language === language ? { ...held, title: words.title ?? '', description: words.text } : held)),
  };
}
