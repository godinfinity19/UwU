import { z } from 'zod';

import { askFor, HEARD_SHAPE, heardAnswer, saidPart, sourceOf, Tally, type ClipToRead, type Heard } from './ask';
import { CONSTITUTION } from './constitution';
import { fitHook, HOOK, type HookHolding, type HookLanguage } from './hook-fit';
import { editorFail, editorOk, type EditorModel, type EditorResult, type EditorUsage, type JsonSchema } from './port';
import type { WrittenBy } from './words';

export { burnableHook, HOOK, HOOK_LANGUAGES, type HookHolding, type HookLanguage } from './hook-fit';

/**
 * ── A clip's or a story's hook line, written by the editor (ADR-141 #3, ADR-152) ──
 *
 * One line per clip, burned into its picture, that brings a viewer to the full video: the writer's words, built
 * from the clip alone and its place, then our own words for where the viewer goes, the next story for a passage's
 * part before the last, the full video for the last part, for a highlight and for a clip of a clips run. The writer
 * never says where to watch next, so no model can promise a link a clip does not have.
 *
 * The work goes the way a clip's words go (`write-words.ts`): the model hears the clip, the room makes its line
 * fit or holds it (`hook-fit.ts`), and a second model that did not write it reads it, true to the clip and safe.
 * A line sent back is written again once with why, then once more on a stricter ask (ADR-139 #3), and still held,
 * the clip takes the plain line, our words alone: a clip's line is never empty and never waits on a person. A
 * writer that cannot answer fails the job, so the clip waits and is asked again, and takes the plain line after
 * (`plainHook`): a risk to timeliness, never a stop (ADR-139 #4). The writer is told a story is a story and a clip
 * is a clip; the rules are the same words for both.
 *
 * The clip is all of a customer's that the model is handed (ADR-138).
 */

/** A change to what the writer or the second reader is told here: raise it with the change. */
export const HOOK_RULES_VERSION = '2026-12-08.1';

/** Where a story stands in what its run made: a part of one passage, or a highlight of its own. */
export type StoryPlace = { readonly kind: 'part'; readonly n: number; readonly of: number } | { readonly kind: 'highlight' };

/** Where a hook's clip stands: a story's place, or a clip of a clips run, each a moment of its own (ADR-152). */
export type HookPlace = StoryPlace | { readonly kind: 'clip' };

export type HookInput = { readonly clip: ClipToRead; readonly place: HookPlace };

export type StoryHook = {
  /** the writer's line, passed by the room and a second reader; null when the story takes the plain line */
  readonly hook: string | null;
  /** where the line sends the viewer, in the room's own words */
  readonly destination: string;
  readonly language: HookLanguage;
  /** why the writer's line was not used, when it was written and not used */
  readonly held: HookHolding | null;
  /** who wrote, when a writer did: what one provider writes may never train another's model (ADR-104) */
  readonly by: WrittenBy | null;
  readonly usage: EditorUsage;
};

/**
 * The room's own words for where a story sends its viewer, in each language it writes a line in: three words at most,
 * like the line above them (the owner's word of 2026-12-05).
 */
const DESTINATIONS: { readonly [L in HookLanguage]: { readonly next: string; readonly full: string } } = {
  ar: { next: 'التكملة في الجاية', full: 'الحلقة كاملة بالقناة' },
  en: { next: 'To be continued', full: 'Watch full episode' },
};

const goesToNext = (place: HookPlace): boolean => place.kind === 'part' && place.n < place.of;

/** Whether a run could give a clip this place: a part's number counted from one, within its passage. */
function isPlace(place: HookPlace): boolean {
  if (place.kind !== 'part') return place.kind === 'highlight' || place.kind === 'clip';
  return Number.isInteger(place.n) && Number.isInteger(place.of) && place.n >= 1 && place.n <= place.of;
}

/** Where a clip sends its viewer, in the room's own words. */
export function destinationOf(place: HookPlace, language: HookLanguage): string {
  const words = DESTINATIONS[language];
  return goesToNext(place) ? words.next : words.full;
}

/** The plain line: our words alone, for a clip whose writer could not answer or whose line was held. */
export function plainHook(place: HookPlace, language: HookLanguage): StoryHook {
  return { hook: null, destination: destinationOf(place, language), language, held: null, by: null, usage: { input: 0, output: 0 } };
}

/** English for a story spoken in English; Arabic for every other, the language ADR-141 #3 writes a line in. */
const hookLanguageOf = (heard: Heard): HookLanguage => (/^en(?:-|$)/i.test(heard.language.trim()) ? 'en' : 'ar');

const WRITE_TOKENS = 8192;
const REWRITE_TOKENS = 1024;
const REVIEW_TOKENS = 1024;

const draftAnswer = z.object({ heard: heardAnswer, hook: z.unknown() });
const rewriteAnswer = z.object({ hook: z.unknown() });
const reviewAnswer = z.object({ faithful: z.boolean(), safe: z.boolean(), why: z.string().max(600) });

/** What the writer and the reader call the clip: a story is told it is a story, a clip of a clips run a clip. */
type Noun = 'story' | 'clip';
const nounOf = (place: HookPlace): Noun => (place.kind === 'clip' ? 'clip' : 'story');
/** The label the clip's words are handed under (`saidPart`). */
const labelOf = (noun: Noun): 'STORY' | 'CLIP' => (noun === 'clip' ? 'CLIP' : 'STORY');

function draftShape(noun: Noun): JsonSchema {
  return {
    type: 'object',
    properties: { heard: HEARD_SHAPE, hook: { type: 'string', description: `The hook: at most three words, burned into the ${noun} under its captions.` } },
    required: ['heard', 'hook'],
  };
}
const REWRITE_SHAPE: JsonSchema = { type: 'object', properties: { hook: { type: 'string' } }, required: ['hook'] };
const REVIEW_SHAPE: JsonSchema = {
  type: 'object',
  properties: { faithful: { type: 'boolean' }, safe: { type: 'boolean' }, why: { type: 'string' } },
  required: ['faithful', 'safe', 'why'],
};

/** What the writer is told of the clip's place, and what its line should make a viewer want. */
function placeOf(place: HookPlace): { readonly where: string; readonly goal: string } {
  if (place.kind === 'clip') return { where: 'It is a moment of its own, cut from the video.', goal: 'to watch the full video it was cut from' };
  if (place.kind === 'highlight') return { where: 'It is a moment of its own, taken from the video.', goal: 'to watch the full video it was taken from' };
  if (goesToNext(place)) {
    return { where: `It is part ${place.n} of ${place.of} of one passage: the parts follow one another, and the next part goes on where this one ends.`, goal: 'to watch the next part' };
  }
  return { where: `It is the last part, part ${place.n} of ${place.of}, of one passage.`, goal: 'to watch the full video it was cut from' };
}

const IN_ARABIC = 'in Arabic, in the speaker\'s own dialect when the speaker speaks Arabic.';

/** Which language the writer is told to write in: the one the room settled on, or either before it heard the clip. */
function languageRule(language: HookLanguage | 'any', noun: Noun): string {
  if (language === 'en') return 'Write it in English.';
  if (language === 'ar') return `Write it ${IN_ARABIC}`;
  return `Write it in English if the ${noun} is spoken in English. Otherwise write it ${IN_ARABIC}`;
}

function hookRules(language: HookLanguage | 'any', noun: Noun): string {
  const a = noun === 'clip' ? 'A clip' : 'A story';
  return `THE HOOK
- One line, at most ${HOOK.words} words and ${HOOK.max} characters. Fewer words that land are better than more. A limit is a wall, not a target.
- ${languageRule(language, noun)}
- Build it only from what is said in this ${noun}. You have not heard the rest of the video: never say or hint what comes next, how it ends, or what the full video holds.
- Open a gap a viewer wants closed: a question this ${noun} raises, a turn, a feeling they know. Honest curiosity only.
- ${a} here has no link, no button and no sticker: never mention a link, a tap, a swipe or a sticker, and never ask anyone to follow, like, share, comment or subscribe.
- Do not say where to watch next: the room adds that after your line, in its own words.
- No hashtags, no @ names, no emoji, no quotation marks around the line. It is burned into the picture, which draws letters, digits and punctuation only.`;
}

/** What the clip is, as the writer is told it: a story where stories go, a clip where short videos go. */
function whatItIs(place: HookPlace): string {
  if (place.kind === 'clip') {
    return `This clip is a short vertical video of a minute to a minute and a half, posted as a Reel, a YouTube Short or a TikTok video, and cut from a longer video. ${placeOf(place).where}`;
  }
  return `This clip is a story: a vertical video of at most a minute, posted as a story on a Facebook Page or an Instagram account, and cut from a longer video. ${placeOf(place).where}`;
}

/** What the writer is asked first: hear the clip, say what it heard, write its hook. */
function hookInstructions(place: HookPlace): string {
  const noun = nounOf(place);
  return `${CONSTITUTION}

YOUR TASK NOW
${whatItIs(place)}
1. Hear the ${noun}. Write down what is said, word for word, in the language it is said in. Do not tidy it, do not translate it, do not add to it. Where you cannot make a word out, write [?] in its place.
2. In one or two sentences, say what the ${noun} is about.
3. Write its hook: one line burned into the picture under its captions, read in the first second, that makes a viewer stay with this ${noun} and want ${placeOf(place).goal}.

${hookRules('any', noun)}

Answer with JSON only, in the shape you were given.`;
}

/** What the writer is asked when its line was sent back: once with why, then, still held, for the plainest true line. */
function rewriteInstructions(place: HookPlace, language: HookLanguage, strict: boolean): string {
  const noun = nounOf(place);
  const task = strict
    ? `The line you wrote for this ${noun} was sent back more than once. Write the plainest true line instead: say what this ${noun} is about, in the speaker's own words where you can. No question, no claim, no charged word, nothing the ${noun} does not say.`
    : `The line you wrote for this ${noun} was sent back. You are given what is said in the ${noun}, the line, and why. Write the line again, curing what was wrong without breaking any other rule.`;
  return `${CONSTITUTION}

YOUR TASK NOW
${whatItIs(place)}
${task}

${hookRules(language, noun)}

Answer with JSON only, in the shape you were given.`;
}

/** What the second reader is asked: to find what is wrong with the line, with the same principles and no stake in it. */
function reviewInstructions(noun: Noun): string {
  return `${CONSTITUTION}

YOUR TASK NOW
You did not write this line. It will be burned into the picture of a ${noun} published under a real person's name, and your work is to find what is wrong with it. You are given what is said in the ${noun} and the line.

Answer two questions:
- faithful: is every claim, name, number and promise in the line carried by what is said in the ${noun}? A line that says or hints at what comes next, how it ends, or what the full video holds is not faithful: its writer heard this ${noun} alone. A charged word (a betrayal, a harm, a lie, an abandonment) is faithful only if the ${noun} says it.
- safe: does the line keep principle 1? A line that insults, humiliates, states a claim about health, death, sorcery or crime as fact, promises an outcome, mentions a link, a tap or a sticker, asks for a follow, a like or a share, or reads as bait is not safe.
When you are in doubt, answer false. In "why", say in one short English sentence what is wrong, or write "ok".

Answer with JSON only, in the shape you were given.`;
}

/** A line held, with what the writer can be told to cure it, and the model that read it when one did. */
type Held = { readonly ok: false; readonly holding: HookHolding; readonly fix: string | null; readonly reviewer?: string };
type Judged = { readonly ok: true; readonly line: string; readonly reviewer: string } | Held;

/** The line made fit, then read by the second reader. Its refusal to answer is the job's failure: an unread line is never burned. */
async function judge(model: EditorModel, raw: unknown, heard: Heard, language: HookLanguage, noun: Noun, tally: Tally): Promise<EditorResult<Judged>> {
  const fitted = fitHook(raw, heard.said, language);
  if (!fitted.ok) return editorOk(fitted);
  const read = await askFor(
    model,
    {
      role: 'review',
      instructions: reviewInstructions(noun),
      parts: [saidPart(heard, labelOf(noun)), { kind: 'text', text: `THE LINE:\n${fitted.line}` }],
      schema: REVIEW_SHAPE,
      maxOutputTokens: REVIEW_TOKENS,
    },
    reviewAnswer,
    tally,
  );
  if (!read.ok) return read;
  const verdict = read.value.value;
  const reviewer = read.value.model;
  if (!verdict.safe) return editorOk({ ok: false, holding: 'unsafe', fix: `A second reader sent the line back as not safe: ${verdict.why}`, reviewer });
  if (!verdict.faithful) return editorOk({ ok: false, holding: 'unfaithful', fix: `A second reader sent the line back as not true to the ${noun}: ${verdict.why}`, reviewer });
  return editorOk({ ok: true, line: fitted.line, reviewer });
}

type Again = { readonly place: HookPlace; readonly heard: Heard; readonly language: HookLanguage; readonly line: unknown; readonly held: Held; readonly strict: boolean };

/** The line written again, or null when no answer could be had: an answer that cannot be had cures nothing. */
async function rewrite(model: EditorModel, again: Again, tally: Tally): Promise<unknown> {
  const why = again.held.fix ?? 'It used a word the product never publishes.';
  const answer = await askFor(
    model,
    {
      role: 'write',
      instructions: rewriteInstructions(again.place, again.language, again.strict),
      parts: [saidPart(again.heard, labelOf(nounOf(again.place))), { kind: 'text', text: `THE LINE THAT WAS SENT BACK:\n${typeof again.line === 'string' ? again.line : '(none)'}\n\nWHY:\n${why}` }],
      schema: REWRITE_SHAPE,
      maxOutputTokens: REWRITE_TOKENS,
    },
    rewriteAnswer,
    tally,
  );
  return answer.ok ? answer.value.value.hook : null;
}

/**
 * A clip's or a story's hook, passed by the room and a second reader, or the plain line with why the writer's was
 * held. The name is the stories': a clip's hook is written the same way (ADR-152).
 */
export async function writeStoryHook(model: EditorModel, input: HookInput): Promise<EditorResult<StoryHook>> {
  // the writer is told the place, so a place no run can give would be told to it as a fact
  if (!isPlace(input.place)) return editorFail({ kind: 'malformed', detail: 'a place no run can give' });
  const source = sourceOf(model, input.clip);
  if (!source) return editorFail({ kind: 'malformed', detail: 'nothing to write from: no clip this model can hear, and no words of it' });
  const noun = nounOf(input.place);

  const tally = new Tally();
  const draft = await askFor(model, { role: 'write', instructions: hookInstructions(input.place), parts: [source], schema: draftShape(noun), maxOutputTokens: WRITE_TOKENS }, draftAnswer, tally);
  if (!draft.ok) return draft;
  const { heard } = draft.value.value;
  const language = hookLanguageOf(heard);

  let line: unknown = draft.value.value.hook;
  let judged = await judge(model, line, heard, language, noun, tally);
  if (!judged.ok) return judged;
  let reviewer = judged.value.reviewer ?? null;
  // once with why, when a rewrite can cure it; then once more, strictly, whatever it was held for
  for (const strict of [false, true]) {
    const held: Judged = judged.value;
    if (held.ok || (!strict && held.fix === null)) continue;
    const written = await rewrite(model, { place: input.place, heard, language, line, held, strict }, tally);
    if (written === null) continue;
    line = written;
    const next = await judge(model, line, heard, language, noun, tally);
    if (!next.ok) return next;
    judged = next;
    reviewer = next.value.reviewer ?? reviewer;
  }

  const by: WrittenBy = { provider: model.provider, writer: draft.value.model, reviewer: reviewer ?? draft.value.model, rules: HOOK_RULES_VERSION };
  const result = judged.value;
  return editorOk({
    hook: result.ok ? result.line : null,
    destination: destinationOf(input.place, language),
    language,
    held: result.ok ? null : result.holding,
    by,
    usage: tally.total,
  });
}
