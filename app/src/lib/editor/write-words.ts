import { z } from 'zod';

import type { PublishingPlatform } from '@/types/db';

import { askFor, HEARD_SHAPE, heardAnswer, languageOf, saidPart, sourceOf, Tally, type ClipToRead, type Heard } from './ask';
import { askedIn, REVIEW_INSTRUCTIONS, rewriteInstructions, RULES_VERSION, writeInstructions } from './constitution';
import { fit, type RawWords } from './guard';
import { editorFail, editorOk, type EditorModel, type EditorResult, type JsonSchema } from './port';
import { WRITING } from './platforms';
import { SENSITIVE_TOPICS, type ClipWords, type HeldWords, type Holding, type SensitiveTopic, type WriteOutcome, type WrittenWords } from './words';

/**
 * ── The editor's one job today: a clip's words for each platform (ADR-137) ───
 *
 * Whoever sits in the seat (`port.ts`), the work goes the same way:
 *
 *   1. the model hears the clip, writes down what is said, and writes each platform's words;
 *   2. the room makes each platform's words fit or holds them (`guard.ts`): lengths as the platform counts them,
 *      the two word lists, nothing cut short;
 *   3. a second model, which did not write them, reads the words against what is said and answers two questions
 *      for each platform: is it true to the clip, is it safe;
 *   4. what failed step 2 or step 3 for a reason a rewrite can cure is written again, once, and goes through both
 *      again.
 *
 * What passes is handed back; what does not is held, each with its one reason, for a person. Words nobody read a
 * second time never leave the room: a second reader that cannot be reached fails the job. A model that does not hear
 * is given the clip's words instead (the product's own listener, when it is there), so the same job runs on a
 * text-only model with no change here.
 *
 * The clip is all of a customer's that a model is handed (ADR-138): nothing about the video it was cut from, and
 * nothing read from a platform. What is said in the clip is the only source, so it is the only thing sent.
 */

export type WriteInput = {
  readonly platforms: readonly PublishingPlatform[];
  readonly clip: ClipToRead;
  /**
   * a language code to write every platform's words in instead of the speaker's: a YouTube video's words in another
   * language (ADR-155). Checked as a code by the caller, since it is written into the instructions
   */
  readonly language?: string;
};

/** What one job keeps between its asks: the seat, what was heard, what it cost, and the language asked for. */
type Room = { readonly model: EditorModel; readonly heard: Heard; readonly tally: Tally; readonly language: string | undefined };

const WRITE_TOKENS = 8192;
const REWRITE_TOKENS = 4096;
const REVIEW_TOKENS = 2048;

const rawWords = z.object({ title: z.unknown().optional(), text: z.unknown().optional(), tags: z.unknown().optional(), alt: z.unknown().optional() });
const draftAnswer = z.object({ heard: heardAnswer, platforms: z.record(z.string(), rawWords) });
const rewriteAnswer = z.object({ platforms: z.record(z.string(), rawWords) });
const reviewAnswer = z.object({
  sensitive: z.array(z.string()).max(SENSITIVE_TOPICS.length * 2),
  platforms: z.record(z.string(), z.object({ faithful: z.boolean(), safe: z.boolean(), why: z.string().max(600) })),
});

type Review = z.infer<typeof reviewAnswer>;

/** One platform's words in the shape a model answers with: only the fields its rules have. */
function wordsShape(platform: PublishingPlatform): JsonSchema {
  const rules = WRITING[platform];
  const properties: Record<string, unknown> = { text: { type: 'string' }, tags: { type: 'array', items: { type: 'string' }, maxItems: rules.tags.kind === 'none' ? 0 : rules.tags.aim + 2 } };
  const required = ['text', 'tags'];
  if (rules.title) {
    properties.title = { type: 'string' };
    required.push('title');
  }
  if (rules.alt) {
    properties.alt = { type: 'string' };
    required.push('alt');
  }
  return { type: 'object', properties, required };
}

function platformsShape(platforms: readonly PublishingPlatform[], each: (platform: PublishingPlatform) => JsonSchema): JsonSchema {
  return { type: 'object', properties: Object.fromEntries(platforms.map((platform) => [platform, each(platform)])), required: [...platforms] };
}

function draftShape(platforms: readonly PublishingPlatform[]): JsonSchema {
  return { type: 'object', properties: { heard: HEARD_SHAPE, platforms: platformsShape(platforms, wordsShape) }, required: ['heard', 'platforms'] };
}

function reviewShape(platforms: readonly PublishingPlatform[]): JsonSchema {
  const verdict = (): JsonSchema => ({ type: 'object', properties: { faithful: { type: 'boolean' }, safe: { type: 'boolean' }, why: { type: 'string' } }, required: ['faithful', 'safe', 'why'] });
  const sensitive = { type: 'array', items: { type: 'string', enum: [...SENSITIVE_TOPICS] }, maxItems: SENSITIVE_TOPICS.length };
  return { type: 'object', properties: { sensitive, platforms: platformsShape(platforms, verdict) }, required: ['sensitive', 'platforms'] };
}

type Standing = { readonly words: ClipWords; readonly held: HeldWords; readonly fixes: Partial<Record<PublishingPlatform, string>> };

/** Each platform's words made fit, or held with why, and with what the editor can be told to cure it. */
function fitAll(platforms: readonly PublishingPlatform[], written: Readonly<Record<string, RawWords>>, said: string): Standing {
  const words: Partial<Record<PublishingPlatform, WrittenWords>> = {};
  const held: Partial<Record<PublishingPlatform, Holding>> = {};
  const fixes: Partial<Record<PublishingPlatform, string>> = {};
  for (const platform of platforms) {
    const result = fit(platform, written[platform] ?? {}, said);
    if (result.ok) {
      words[platform] = result.words;
      continue;
    }
    held[platform] = result.holding;
    if (result.fix) fixes[platform] = result.fix;
  }
  return { words, held, fixes };
}

/** What the second reader said of each platform it read: a holding and what to cure, for the ones it sent back. */
function readReview(platforms: readonly PublishingPlatform[], review: Review): { readonly held: HeldWords; readonly fixes: Partial<Record<PublishingPlatform, string>> } {
  const held: Partial<Record<PublishingPlatform, Holding>> = {};
  const fixes: Partial<Record<PublishingPlatform, string>> = {};
  for (const platform of platforms) {
    const verdict = review.platforms[platform];
    // words the reader did not answer for were not read: they do not pass
    const holding: Holding | null = !verdict || !verdict.safe ? 'unsafe' : verdict.faithful ? null : 'unfaithful';
    if (!holding) continue;
    held[platform] = holding;
    fixes[platform] = `A second reader sent these words back as ${holding === 'unsafe' ? 'not safe' : 'not true to the clip'}: ${verdict?.why ?? 'it gave no answer for them'}`;
  }
  return { held, fixes };
}

type PerPlatform<T> = { readonly [P in PublishingPlatform]?: T };

const keysOf = <T extends object>(record: T): PublishingPlatform[] => Object.keys(record) as PublishingPlatform[];

/** The platforms of a record that `keep` says to keep, each with what it had. */
function pick<T>(record: PerPlatform<T>, keep: (platform: PublishingPlatform) => boolean): PerPlatform<T> {
  const kept: { [P in PublishingPlatform]?: T } = {};
  for (const platform of keysOf(record)) {
    const value = record[platform];
    if (value !== undefined && keep(platform)) kept[platform] = value;
  }
  return kept;
}

/** The second reader's answer for words that fit. Its refusal to answer is the job's failure: unread words do not pass. */
async function review({ model, heard, tally, language }: Room, words: ClipWords): Promise<EditorResult<{ readonly review: Review; readonly model: string }>> {
  const platforms = keysOf(words);
  const answer = await askFor(
    model,
    {
      role: 'review',
      instructions: REVIEW_INSTRUCTIONS,
      parts: [
        saidPart(heard),
        { kind: 'text', text: `${askedIn(language)}THE TOPICS YOU MAY NAME AS SENSITIVE: ${SENSITIVE_TOPICS.join(', ')}\n\nTHE WORDS WRITTEN FOR EACH PLATFORM:\n${JSON.stringify(words, null, 1)}` },
      ],
      schema: reviewShape(platforms),
      maxOutputTokens: REVIEW_TOKENS,
    },
    reviewAnswer,
    tally,
  );
  return answer.ok ? editorOk({ review: answer.value.value, model: answer.value.model }) : answer;
}

/** The platforms that were sent back, written again with what was wrong; an answer that cannot be had cures nothing. */
async function rewrite({ model, heard, tally, language }: Room, fixes: Partial<Record<PublishingPlatform, string>>): Promise<Readonly<Record<string, RawWords>>> {
  const platforms = keysOf(fixes);
  const answer = await askFor(
    model,
    {
      role: 'write',
      instructions: rewriteInstructions(platforms, language),
      parts: [saidPart(heard), { kind: 'text', text: `WHY EACH WAS SENT BACK:\n${platforms.map((platform) => `- ${platform}: ${fixes[platform]}`).join('\n')}` }],
      schema: { type: 'object', properties: { platforms: platformsShape(platforms, wordsShape) }, required: ['platforms'] },
      maxOutputTokens: REWRITE_TOKENS,
    },
    rewriteAnswer,
    tally,
  );
  return answer.ok ? answer.value.value.platforms : {};
}

function sensitiveOf(named: readonly string[]): SensitiveTopic[] {
  return SENSITIVE_TOPICS.filter((topic) => named.includes(topic));
}

type Passed = { readonly words: ClipWords; readonly held: HeldWords; readonly sensitive: readonly string[]; readonly reviewer: string | null };

/** Fit, then read by the second reader: what passed both, what was held with why, and what a rewrite could cure. */
async function judge(
  room: Room,
  platforms: readonly PublishingPlatform[],
  written: Readonly<Record<string, RawWords>>,
): Promise<EditorResult<Passed & { readonly fixes: Partial<Record<PublishingPlatform, string>> }>> {
  const fitted = fitAll(platforms, written, room.heard.said);
  if (keysOf(fitted.words).length === 0) return editorOk({ words: {}, held: fitted.held, fixes: fitted.fixes, sensitive: [], reviewer: null });
  const read = await review(room, fitted.words);
  if (!read.ok) return read;
  const verdicts = readReview(keysOf(fitted.words), read.value.review);
  return editorOk({
    words: pick(fitted.words, (platform) => !(platform in verdicts.held)),
    held: { ...fitted.held, ...verdicts.held },
    fixes: { ...fitted.fixes, ...verdicts.fixes },
    sensitive: read.value.review.sensitive,
    reviewer: read.value.model,
  });
}

/** A clip's words for the platforms asked, each passed by the room and a second reader, or held with why. */
export async function writeClipWords(model: EditorModel, input: WriteInput): Promise<EditorResult<WriteOutcome>> {
  const platforms = [...new Set(input.platforms)].filter((platform) => platform in WRITING);
  if (platforms.length === 0) return editorFail({ kind: 'malformed', detail: 'no platform to write for' });
  const source = sourceOf(model, input.clip);
  if (!source) return editorFail({ kind: 'malformed', detail: 'nothing to write from: no clip this model can hear, and no words of it' });

  const tally = new Tally();
  const instructions = writeInstructions(platforms, input.language);
  const draft = await askFor(model, { role: 'write', instructions, parts: [source], schema: draftShape(platforms), maxOutputTokens: WRITE_TOKENS }, draftAnswer, tally);
  if (!draft.ok) return draft;
  const { heard, platforms: written } = draft.value.value;
  const room: Room = { model, heard, tally, language: input.language };

  const first = await judge(room, platforms, written);
  if (!first.ok) return first;
  let { words, held } = first.value;
  let { sensitive, reviewer } = first.value;

  if (keysOf(first.value.fixes).length > 0) {
    // once: what comes back wrong a second time is a person's to read
    const rewritten = await rewrite(room, first.value.fixes);
    // a platform the editor did not write again keeps the reason it was first held for
    const tried = keysOf(first.value.fixes).filter((platform) => platform in rewritten);
    if (tried.length > 0) {
      const again = await judge(room, tried, rewritten);
      if (!again.ok) return again;
      words = { ...words, ...again.value.words };
      held = pick({ ...held, ...again.value.held }, (platform) => !(platform in again.value.words));
      sensitive = [...sensitive, ...again.value.sensitive];
      reviewer = reviewer ?? again.value.reviewer;
    }
  }

  return editorOk({
    words,
    held,
    language: languageOf(heard),
    sensitive: sensitiveOf(sensitive),
    by: { provider: model.provider, writer: draft.value.model, reviewer: reviewer ?? draft.value.model, rules: RULES_VERSION },
    usage: tally.total,
  });
}
