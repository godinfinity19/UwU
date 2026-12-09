import 'server-only';

import { z } from 'zod';

import type { YouTubeCategory } from '@/lib/publishing/options/types';
import { platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { oneLine } from '@/lib/text';

import { googleErrorOf } from './google';

/**
 * ── The categories a video can be put in (ADR-153) ───────────────────────────
 *
 * `videoCategories.list` (read 2026-12-08): the categories of a country, named in the language asked for (`hl`), one
 * unit of the project's daily quota a read. Only those YouTube marks `assignable` can be given to a video. YouTube names
 * them in the reader's own language, so the window needs no words of ours for them. Read with the account's own token;
 * the reference says a key would do as well.
 */

const CATEGORIES_URL = 'https://www.googleapis.com/youtube/v3/videoCategories';
/**
 * The country whose list is read: one list for every channel, since a channel's country is not kept. Whether YouTube
 * refuses a category of this list for a channel elsewhere is not measured (W-164); a refused upload says so like any.
 */
const REGION = 'US';
/** More categories than YouTube has ever listed for a country: an answer past this is not one. */
const CATEGORIES_MAX = 60;
const CATEGORY_ID = /^\d{1,4}$/;

const categoriesAnswer = z.object({
  items: z
    .array(z.object({ id: z.string().regex(CATEGORY_ID), snippet: z.object({ title: z.string().max(120), assignable: z.boolean() }) }))
    .max(CATEGORIES_MAX)
    .default([]),
});

/** The categories a video can be given, in `language`, as YouTube names them. */
export async function listYouTubeCategories(token: string, language: 'en' | 'ar'): Promise<PlatformResult<readonly YouTubeCategory[]>> {
  const url = new URL(CATEGORIES_URL);
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('regionCode', REGION);
  url.searchParams.set('hl', language);
  const answer = await platformCall({ url: url.toString(), method: 'GET', headers: { authorization: `Bearer ${token}` } }, categoriesAnswer, googleErrorOf);
  if (!answer.ok) return answer;
  return platformOk(
    answer.value.items.filter((item) => item.snippet.assignable).map((item) => ({ id: item.id, title: oneLine(item.snippet.title) })),
  );
}
