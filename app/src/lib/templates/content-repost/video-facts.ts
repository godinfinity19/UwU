import 'server-only';

import { z } from 'zod';

import { readCappedText } from '@/lib/net/capped-body';

/**
 * ── A video's public title and channel (ADR-114 #10) ────────────────────────
 *
 * When a run starts, the control plane asks YouTube's own public listing (its
 * oEmbed answer, which needs no key) what the video is called and whose it is,
 * so the library can name the video instead of the moment it was sent. Read on
 * the server from the address built out of the video's id, never from the
 * pasted link and never from the visitor's browser.
 *
 * One request, four seconds, no second try: a run never waits long for a
 * title and never fails over one. Every way of not getting an answer is a
 * null, and the run is kept without a title.
 */

const LISTING = 'https://www.youtube.com/oembed';
const WATCH = 'https://www.youtube.com/watch?v=';
const TIMEOUT_MS = 4_000;
/** A listing is a few hundred bytes; past this it is not one. */
const MAX_ANSWER_BYTES = 32_768;
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;

/** Only the two members a page shows are named, so the listing's embed code and sizes are dropped as it is read. */
const listing = z.object({
  title: z.string().max(2_000),
  author_name: z.string().max(1_000).nullish(),
});

export type VideoFacts = { readonly title: string; readonly channel: string | null };

/** A text on one line, with the spaces around and inside it made single. */
const onOneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

/** The title and channel of a public YouTube video, or null whenever its listing could not be read. Never throws. */
export async function lookUpVideo(videoId: string, fetcher: typeof fetch = fetch): Promise<VideoFacts | null> {
  if (!VIDEO_ID.test(videoId)) return null;
  const url = new URL(LISTING);
  url.searchParams.set('url', `${WATCH}${videoId}`);
  url.searchParams.set('format', 'json');

  let res: Response;
  try {
    res = await fetcher(url.toString(), { headers: { accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return null;
  }
  if (!res.ok) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const read = await readCappedText(res, MAX_ANSWER_BYTES);
  if (!read.ok) return null;

  let body: unknown;
  try {
    body = JSON.parse(read.text);
  } catch {
    return null;
  }
  const parsed = listing.safeParse(body);
  if (!parsed.success) return null;
  const title = onOneLine(parsed.data.title);
  if (title === '') return null;
  const channel = onOneLine(parsed.data.author_name ?? '');
  return { title, channel: channel === '' ? null : channel };
}
