import 'server-only';

import { z } from 'zod';

import { YOUTUBE_LANGUAGE_CODE } from '@/lib/publishing/options/limits';
import type { YouTubeLanguage } from '@/lib/publishing/options/types';
import { platformOk, type PlatformResult } from '@/lib/publishing/platform-error';
import { platformCall } from '@/lib/publishing/platform-http';
import { oneLine } from '@/lib/text';

import { googleErrorOf } from './google';

/**
 * ── The languages a video's words can be in (ADR-155) ────────────────────────
 *
 * `i18nLanguages.list` (read 2026-12-09): the languages YouTube's own site supports, each a BCP-47 code and its name
 * in the language asked for (`hl`), one unit of the project's daily quota a read. A video's title and description in
 * another language are keyed by such a code (`localizations`, the videos reference). The reference does not say this
 * list is every code `localizations` takes; it is the one list YouTube itself hands out, so the window offers these
 * and no code of ours (W-166). YouTube names them in the reader's language, so the window needs no words for them.
 *
 * A language is an option by itself: one whose code a video's words could not be keyed by, or whose name is no name,
 * is left out and the rest of the list stands, so a code YouTube adds in a shape not known here costs that one
 * language and never the window's other lists.
 */

const LANGUAGES_URL = 'https://www.googleapis.com/youtube/v3/i18nLanguages';
/** More languages than YouTube's site has ever had: an answer past this is not one. */
const LANGUAGES_MAX = 300;
/** Longer than any language's name in any language. */
const NAME_MAX = 120;

const languagesAnswer = z.object({
  items: z
    .array(z.object({ snippet: z.object({ hl: z.string(), name: z.string() }) }))
    .max(LANGUAGES_MAX)
    .default([]),
});

/** The languages a video's words can be in, named in `language`, as YouTube lists them. */
export async function listYouTubeLanguages(token: string, language: 'en' | 'ar'): Promise<PlatformResult<readonly YouTubeLanguage[]>> {
  const url = new URL(LANGUAGES_URL);
  url.searchParams.set('part', 'snippet');
  url.searchParams.set('hl', language);
  const answer = await platformCall({ url: url.toString(), method: 'GET', headers: { authorization: `Bearer ${token}` } }, languagesAnswer, googleErrorOf);
  if (!answer.ok) return answer;
  const usable = answer.value.items.filter(({ snippet }) => YOUTUBE_LANGUAGE_CODE.test(snippet.hl) && snippet.name.trim() !== '' && snippet.name.length <= NAME_MAX);
  return platformOk(usable.map(({ snippet }) => ({ code: snippet.hl, name: oneLine(snippet.name) })));
}
