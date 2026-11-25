import { z } from 'zod';

import type { PublishingPlatform } from '@/types/db';

import { REVIEW_INSTRUCTIONS, rewriteInstructions, RULES_VERSION, writeInstructions } from './constitution';
import { fit, type RawWords } from './guard';
import { editorFail, editorOk, type EditorAnswer, type EditorAsk, type EditorModel, type EditorPart, type EditorResult, type EditorUsage, type JsonSchema } from './port';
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
 */

/** A clip to write for: its bytes for a model that hears, its words for one that does not. Either is enough. */
export type ClipToRead = { readonly bytes?: Uint8Array; readonly words?: string };

export type WriteInput = {
  readonly platforms: readonly PublishingPlatform[];
  readonly clip: ClipToRead;
  /** public facts about the long video the clip was cut from: context for the model, never a source */
  readonly from?: { readonly title: string | null; readonly channel: string | null };
};

const WRITE_TOKENS = 8192;
const REWRITE_TOKENS = 4096;
const REVIEW_TOKENS = 2048;
/** The longest transcript kept: about an hour of speech, far beyond a clip. */
const SAID_MAX = 120_000;
const LANGUAGE_TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/;

const rawWords = z.object({ title: z.unknown().optional(), text: z.unknown().optional(), tags: z.unknown().optional(), alt: z.unknown().optional() });
const draftAnswer = z.object({
  heard: z.object({ language: z.string().max(40), said: z.string().max(SAID_MAX), about: z.string().max(4000) }),
  platforms: z.record(z.string(), rawWords),
});
const rewriteAnswer = z.object({ platforms: z.record(z.string(), rawWords) });
const reviewAnswer = z.object({
  sensitive: z.array(z.string()).max(SENSITIVE_TOPICS.length * 2),
  platforms: z.record(z.string(), z.object({ faithful: z.boolean(), safe: z.boolean(), why: z.string().max(600) })),
});

type Heard = z.infer<typeof draftAnswer>['heard'];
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
  const heard = {
    type: 'object',
    properties: {
      language: { type: 'string', description: 'The language and region spoken, as a BCP 47 tag: ar-EG, ar-SA, en-US.' },
      said: { type: 'string', description: 'Everything said in the clip, word for word, in its own language.' },
      about: { type: 'string', description: 'One or two sentences: what the clip is about.' },
    },
    required: ['language', 'said', 'about'],
  };
  return { type: 'object', properties: { heard, platforms: platformsShape(platforms, wordsShape) }, required: ['heard', 'platforms'] };
}

function reviewShape(platforms: readonly PublishingPlatform[]): JsonSchema {
  const verdict = (): JsonSchema => ({ type: 'object', properties: { faithful: { type: 'boolean' }, safe: { type: 'boolean' }, why: { type: 'string' } }, required: ['faithful', 'safe', 'why'] });
  const sensitive = { type: 'array', items: { type: 'string', enum: [...SENSITIVE_TOPICS] }, maxItems: SENSITIVE_TOPICS.length };
  return { type: 'object', properties: { sensitive, platforms: platformsShape(platforms, verdict) }, required: ['sensitive', 'platforms'] };
}

/** What every ask of one job has cost, added up. */
class Tally {
  input = 0;
  output = 0;
  add(usage: EditorUsage): void {
    this.input += usage.input;
    this.output += usage.output;
  }
  get total(): EditorUsage {
    return { input: this.input, output: this.output };
  }
}

/** One ask, its answer read with the room's own schema. An answer in another shape is asked for once more, then refused. */
async function askFor<T>(model: EditorModel, ask: EditorAsk, schema: z.ZodType<T>, tally: Tally): Promise<EditorResult<{ readonly value: T; readonly model: string }>> {
  let last = 'no answer';
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const answer: EditorResult<EditorAnswer> = await model.ask(ask);
    if (!answer.ok) {
      // an answer that was not JSON is asked for again like one in the wrong shape; any other refusal ends the job
      if (answer.error.kind !== 'malformed') return answer;
      last = answer.error.detail;
      continue;
    }
    tally.add(answer.value.usage);
    const parsed = schema.safeParse(answer.value.json);
    if (parsed.success) return editorOk({ value: parsed.data, model: answer.value.model });
    last = parsed.error.issues[0]?.message ?? 'unexpected shape';
  }
  return editorFail({ kind: 'malformed', detail: last });
}

/** What the model is given to write from: the clip itself when it hears and there is one, the clip's words otherwise. */
function sourceOf(model: EditorModel, clip: ClipToRead): EditorPart | null {
  if (model.hears && clip.bytes && clip.bytes.byteLength > 0) return { kind: 'clip', bytes: clip.bytes };
  const words = clip.words?.trim();
  return words ? { kind: 'text', text: `WHAT IS SAID IN THE CLIP, word for word:\n${words}` } : null;
}

function contextOf(from: WriteInput['from']): EditorPart[] {
  const lines = [from?.title ? `The long video's title: ${from.title}` : null, from?.channel ? `The channel: ${from.channel}` : null].filter((line) => line !== null);
  if (lines.length === 0) return [];
  return [{ kind: 'text', text: `CONTEXT ONLY (it may not describe this clip, and it is never a source for your words):\n${lines.join('\n')}` }];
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

function saidPart(heard: Heard): EditorPart {
  return { kind: 'text', text: `WHAT IS SAID IN THE CLIP, word for word (language: ${heard.language}):\n${heard.said || '(nothing is said)'}\n\nWHAT THE CLIP IS ABOUT:\n${heard.about}` };
}

/** The second reader's answer for words that fit. Its refusal to answer is the job's failure: unread words do not pass. */
async function review(model: EditorModel, heard: Heard, words: ClipWords, tally: Tally): Promise<EditorResult<{ readonly review: Review; readonly model: string }>> {
  const platforms = keysOf(words);
  const answer = await askFor(
    model,
    {
      role: 'review',
      instructions: REVIEW_INSTRUCTIONS,
      parts: [saidPart(heard), { kind: 'text', text: `THE TOPICS YOU MAY NAME AS SENSITIVE: ${SENSITIVE_TOPICS.join(', ')}\n\nTHE WORDS WRITTEN FOR EACH PLATFORM:\n${JSON.stringify(words, null, 1)}` }],
      schema: reviewShape(platforms),
      maxOutputTokens: REVIEW_TOKENS,
    },
    reviewAnswer,
    tally,
  );
  return answer.ok ? editorOk({ review: answer.value.value, model: answer.value.model }) : answer;
}

/** The platforms that were sent back, written again with what was wrong; an answer that cannot be had cures nothing. */
async function rewrite(model: EditorModel, heard: Heard, fixes: Partial<Record<PublishingPlatform, string>>, tally: Tally): Promise<Readonly<Record<string, RawWords>>> {
  const platforms = keysOf(fixes);
  const answer = await askFor(
    model,
    {
      role: 'write',
      instructions: rewriteInstructions(platforms),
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
  model: EditorModel,
  platforms: readonly PublishingPlatform[],
  written: Readonly<Record<string, RawWords>>,
  heard: Heard,
  tally: Tally,
): Promise<EditorResult<Passed & { readonly fixes: Partial<Record<PublishingPlatform, string>> }>> {
  const fitted = fitAll(platforms, written, heard.said);
  if (keysOf(fitted.words).length === 0) return editorOk({ words: {}, held: fitted.held, fixes: fitted.fixes, sensitive: [], reviewer: null });
  const read = await review(model, heard, fitted.words, tally);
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
  const draft = await askFor(model, { role: 'write', instructions: writeInstructions(platforms), parts: [...contextOf(input.from), source], schema: draftShape(platforms), maxOutputTokens: WRITE_TOKENS }, draftAnswer, tally);
  if (!draft.ok) return draft;
  const { heard, platforms: written } = draft.value.value;

  const first = await judge(model, platforms, written, heard, tally);
  if (!first.ok) return first;
  let { words, held } = first.value;
  let { sensitive, reviewer } = first.value;

  if (keysOf(first.value.fixes).length > 0) {
    // once: what comes back wrong a second time is a person's to read
    const rewritten = await rewrite(model, heard, first.value.fixes, tally);
    // a platform the editor did not write again keeps the reason it was first held for
    const tried = keysOf(first.value.fixes).filter((platform) => platform in rewritten);
    if (tried.length > 0) {
      const again = await judge(model, tried, rewritten, heard, tally);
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
    language: LANGUAGE_TAG.test(heard.language.trim()) ? heard.language.trim() : 'und',
    sensitive: sensitiveOf(sensitive),
    by: { provider: model.provider, writer: draft.value.model, reviewer: reviewer ?? draft.value.model, rules: RULES_VERSION },
    usage: tally.total,
  });
}
