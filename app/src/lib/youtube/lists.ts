import 'server-only';

import { keptFor } from '@/lib/net/kept-for';
import type { YouTubeCategory, YouTubeLanguage } from '@/lib/publishing/options/types';
import { platformOk, type PlatformResult } from '@/lib/publishing/platform-error';

import { listYouTubeCategories } from './categories';
import { listYouTubeLanguages } from './languages';

/**
 * ── What YouTube offers every video, kept for a day (ADR-157) ────────────────
 *
 * The categories (ADR-153) and the languages (ADR-155) are the same for every channel in a language: the categories
 * of one country and YouTube's own languages, named in the reader's language. Each read is a unit of the project's
 * daily quota, so they are read once a language a day in an isolate and every window that opens in that time is given
 * what was kept. The policies allow keeping such data for 30 days (III.E.4); a day keeps a list YouTube changes close
 * to what it says. A window that has one list and not the other would offer half of what it shows, so both are kept
 * together or neither. A failure is never kept nor handed to another account: an ended sign-in is the asking
 * account's own, and the caller marks it (`channels/youtube.ts`).
 */

export type YouTubeLists = { readonly categories: readonly YouTubeCategory[]; readonly languages: readonly YouTubeLanguage[] };

/** How long the lists are kept: a day. */
const LISTS_KEPT_MS = 24 * 60 * 60_000;

const kept = keptFor<PlatformResult<YouTubeLists>>(LISTS_KEPT_MS);

/** Reads both lists with this account's token, asked together. */
async function readBoth(token: string, language: 'en' | 'ar'): Promise<PlatformResult<YouTubeLists>> {
  const [categories, languages] = await Promise.all([listYouTubeCategories(token, language), listYouTubeLanguages(token, language)]);
  if (!categories.ok) return categories;
  if (!languages.ok) return languages;
  return platformOk({ categories: categories.value, languages: languages.value });
}

/** What YouTube offers a video, in `language`: as kept from a read within the day, or read now with `token`. */
export function readYouTubeLists(token: string, language: 'en' | 'ar'): Promise<PlatformResult<YouTubeLists>> {
  return kept(language, () => readBoth(token, language));
}
