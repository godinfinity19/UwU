import 'server-only';

import { z } from 'zod';

/**
 * ── Whisper's answer, read a word at a time ─────────────────────────────────────────────────────────────────────
 *
 * Cloudflare's schema for the model promises `text` and nothing else: the segments, a segment's words and a word's
 * times may each be missing (cloudflare-docs, `src/content/workers-ai-models/whisper-large-v3-turbo.json`, read
 * 2026-12-24). Read as one shape, a single word without its time threw away ten minutes of good ones and ended the
 * run (ISSUES BUG-100). So a broken word is dropped by itself, an answer that lost more than a few is refused whole,
 * and either way what was wrong is said: the part, the rule and the number that broke it, never a word of the video.
 */

/** A word on the chunk's own clock, in the media service's shape (`clips/hear.py`). */
export type HeardWord = { readonly w: string; readonly t0: number; readonly t1: number };
export type Heard = {
  readonly words: readonly HeardWord[];
  readonly seconds: number;
  /** How many words were dropped and what was wrong with them; absent when every word was read. */
  readonly dropped?: string;
};
export type AnswerRead = { readonly ok: true; readonly value: Heard } | { readonly ok: false; readonly detail: string };

const MOST_SEGMENTS = 5_000;
/** Far more than ten minutes of anyone's speech hold, at about 150 words a minute. */
const MOST_WORDS = 20_000;
/** As long as a word the media service takes (`clips/hear.py` LONGEST_WORD). */
const LONGEST_WORD = 200;
/** How far past the sound's end a word may end: the media service fails the run for one two seconds past its cut. */
const PAST_THE_END_SECONDS = 1;
/** What a chunk may lose and still be used: a caption misses a word, where a whole run would have been lost. */
const FORGIVEN = { words: 3, share: 0.05 } as const;
const LONGEST_DETAIL = 300;

const timeShape = z.number().nonnegative();
const answerShape = z.object({
  text: z.string().optional().catch(undefined),
  transcription_info: z.object({ duration: timeShape }).optional().catch(undefined),
  segments: z.array(z.unknown()).max(MOST_SEGMENTS).nullish(),
});
const segmentShape = z.object({ text: z.string().catch(''), words: z.array(z.unknown()).max(MOST_WORDS).nullish() });
const wordShapeUntil = (latest: number) =>
  z
    .object({ word: z.string().max(LONGEST_WORD), start: timeShape, end: timeShape.max(latest) })
    .refine(({ start, end }) => end >= start, { path: ['end'], message: 'before its start' });

/** A word that was read, or what was wrong with a part of the answer and how many words it held. */
type Piece = { readonly word: HeardWord } | { readonly flaw: string; readonly lost: number };

const atMillisecond = (seconds: number): number => Math.round(seconds * 1000) / 1000;
const countWords = (text: string): number => text.split(/\s+/).filter(Boolean).length;

/** Where a part broke its shape, which rule, and the number that broke it. Text is never repeated. */
function flawOf(error: z.ZodError, part: unknown): string {
  const [issue] = error.issues;
  if (!issue) return 'unread';
  const value = issue.path.reduce<unknown>((inner, key) => (typeof inner === 'object' && inner !== null ? Reflect.get(inner, key) : undefined), part);
  const rule = [issue.path.join('.'), issue.message].filter(Boolean).join(': ');
  return typeof value === 'number' ? `${rule} (${value})` : rule;
}

function readWord(shape: ReturnType<typeof wordShapeUntil>, word: unknown): Piece {
  const read = shape.safeParse(word);
  if (!read.success) return { flaw: flawOf(read.error, word), lost: 1 };
  const { word: said, start, end } = read.data;
  return { word: { w: said, t0: atMillisecond(start), t1: atMillisecond(end) } };
}

/** A segment's words. One that came without them lost as many as its text holds; one with no text is silence. */
function readSegment(shape: ReturnType<typeof wordShapeUntil>, segment: unknown): Piece[] {
  const read = segmentShape.safeParse(segment);
  if (!read.success) return [{ flaw: flawOf(read.error, segment), lost: 1 }];
  const { text, words } = read.data;
  if (words) return words.map((word) => readWord(shape, word));
  const lost = countWords(text);
  return lost > 0 ? [{ flaw: 'a segment without its words', lost }] : [];
}

/** How many words were lost out of how many, and the first things that were wrong. */
function lossOf(flawed: readonly Extract<Piece, { flaw: string }>[], kept: number): { readonly lost: number; readonly all: number; readonly said: string } {
  const lost = flawed.reduce((sum, piece) => sum + piece.lost, 0);
  const flaws = [...new Set(flawed.map(({ flaw }) => flaw))].join('; ');
  return { lost, all: kept + lost, said: `${lost} of ${kept + lost} words: ${flaws}`.slice(0, LONGEST_DETAIL) };
}

/** What Whisper heard, or why its answer cannot be used. */
export function readAnswer(answer: unknown): AnswerRead {
  const read = answerShape.safeParse(answer);
  if (!read.success) return { ok: false, detail: flawOf(read.error, answer).slice(0, LONGEST_DETAIL) };
  const { text, segments, transcription_info: info } = read.data;
  if (!segments && text === undefined) return { ok: false, detail: 'neither text nor segments' };

  const shape = wordShapeUntil((info?.duration ?? Infinity) + PAST_THE_END_SECONDS);
  const pieces = (segments ?? []).flatMap((segment) => readSegment(shape, segment));
  if (pieces.length === 0 && countWords(text ?? '') > 0) return { ok: false, detail: 'text without the words of its segments' };

  const words = pieces.flatMap((piece) => ('word' in piece ? [piece.word] : []));
  const loss = lossOf(pieces.filter((piece) => 'flaw' in piece), words.length);
  if (loss.lost > Math.max(FORGIVEN.words, loss.all * FORGIVEN.share)) return { ok: false, detail: loss.said };
  const seconds = atMillisecond(info?.duration ?? words.at(-1)?.t1 ?? 0);
  return { ok: true, value: { words: words.slice(0, MOST_WORDS), seconds, ...(loss.lost > 0 ? { dropped: loss.said } : {}) } };
}
