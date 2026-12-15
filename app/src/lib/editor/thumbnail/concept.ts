import { z } from 'zod';

import { askFor, HEARD_SHAPE, heardAnswer, saidPart, sourceOf, Tally, type ClipToRead, type Heard } from '../ask';
import { CONSTITUTION } from '../constitution';
import { fitHook, lineLanguageOf, type HookHolding, type HookLanguage, type LineBounds } from '../hook-fit';
import { neverWord } from '../lexicon';
import { editorFail, editorOk, type EditorModel, type EditorPart, type EditorResult, type EditorUsage, type JsonSchema } from '../port';
import type { WrittenBy } from '../words';
import { isThumbnailStyle, PALETTES, THUMBNAIL_STYLES, type Palette, type ThumbnailStyle, type ThumbnailStyleId, type WordsBand } from './styles';

/**
 * ── The idea of a clip's creative thumbnail (ADR-161) ──────────────────────
 *
 * The owner's order of 2026-12-11: not a good frame of the clip, a thumbnail designed the way he designs his own: one
 * idea, a scene built for it, the same people, a few huge words, MrBeast's principles. This is its first ask: the
 * writer hears the clip and designs one idea (what the picture shows, where, what the speaker holds, its colours,
 * where the words go, and the words). The room makes the words fit by a hook's rules at a thumbnail's size and keeps
 * a word it never publishes out of everything the painter will be told (`fitHook`, `neverWord`); a second model that
 * designed nothing reads the idea against what the clip says: true to it, one picture, readable at a glance, safe.
 * An idea sent back is designed again once with why, then held.
 *
 * The words are the room's to set, never the painter's: they leave this module as text, and our typesetter draws them
 * exactly (`layout.ts`). The clip is all of a customer's that a model is handed (ADR-138); the look is a house style's
 * words (`styles.ts`). Import by path: this module carries zod, and `styles.ts` and `layout.ts` are client-safe.
 */

/** A change to what the writer or the second reader is told here: raise it with the change. */
export const CONCEPT_RULES_VERSION = '2026-12-15.1';

/** At most four words: the owner's thumbnails carry two to four, and MrBeast's fewer. Two lines of a phone's grid. */
export const THUMBNAIL_WORDS: LineBounds = { max: 32, words: 4 };

/** The idea, as the painter and the typesetter are handed it. */
export type ThumbnailConcept = {
  readonly idea: string;
  readonly scene: string;
  /** what the speaker holds, one object, or null when they hold nothing new */
  readonly prop: string | null;
  readonly palette: Palette;
  readonly band: WordsBand;
  /** the words our typesetter sets, fit by the room */
  readonly words: string;
  readonly language: HookLanguage;
};

/** Why an idea was not handed on: a holding of its words, or a picture the second reader could not read at a glance. */
export type ConceptHolding = HookHolding | 'unclear';

export type ConceivedThumbnail =
  | { readonly ok: true; readonly concept: ThumbnailConcept; readonly by: WrittenBy; readonly usage: EditorUsage }
  | { readonly ok: false; readonly held: ConceptHolding; readonly why: string; readonly usage: EditorUsage };

const REWRITES = 1;
const WRITE_TOKENS = 8192;
const REWRITE_TOKENS = 2048;
const REVIEW_TOKENS = 1024;
const PALETTE_IDS = Object.keys(PALETTES) as [Palette, ...Palette[]];

const ideaFields = {
  idea: z.string().trim().min(1).max(400),
  scene: z.string().trim().min(1).max(400),
  prop: z.string().trim().max(160),
  palette: z.enum(PALETTE_IDS),
  band: z.enum(['top', 'lower']),
  words: z.unknown(),
};
const ideaAnswer = z.object(ideaFields);
const draftAnswer = z.object({ heard: heardAnswer, ...ideaFields });
const reviewAnswer = z.object({ faithful: z.boolean(), oneIdea: z.boolean(), glance: z.boolean(), safe: z.boolean(), why: z.string().max(600) });
type IdeaAnswer = z.infer<typeof ideaAnswer>;

function ideaShape(style: ThumbnailStyle): Record<string, JsonSchema> {
  return {
    idea: { type: 'string', description: 'One sentence: the one picture the thumbnail shows.' },
    scene: { type: 'string', description: 'Where it happens: the place built around the speaker.' },
    prop: { type: 'string', description: 'The one object the speaker holds, or an empty string.' },
    palette: { type: 'string', enum: [...style.palettes] },
    band: { type: 'string', enum: ['top', 'lower'] },
    words: { type: 'string', description: `The words set on the picture: at most ${THUMBNAIL_WORDS.words}.` },
  };
}
const draftShape = (style: ThumbnailStyle): JsonSchema => ({
  type: 'object',
  properties: { heard: HEARD_SHAPE, ...ideaShape(style) },
  required: ['heard', 'idea', 'scene', 'prop', 'palette', 'band', 'words'],
});
const rewriteShape = (style: ThumbnailStyle): JsonSchema => ({ type: 'object', properties: ideaShape(style), required: ['idea', 'scene', 'prop', 'palette', 'band', 'words'] });
const REVIEW_SHAPE: JsonSchema = {
  type: 'object',
  properties: { faithful: { type: 'boolean' }, oneIdea: { type: 'boolean' }, glance: { type: 'boolean' }, safe: { type: 'boolean' }, why: { type: 'string' } },
  required: ['faithful', 'oneIdea', 'glance', 'safe', 'why'],
};

const IN_ARABIC = "in Arabic, in the speaker's own dialect when the speaker speaks Arabic.";

function languageRule(language: HookLanguage | 'any'): string {
  if (language === 'en') return 'Write the words in English.';
  if (language === 'ar') return `Write the words ${IN_ARABIC}`;
  return `Write the words in English if the clip is spoken in English. Otherwise write them ${IN_ARABIC}`;
}

/** The rules of a thumbnail, the same words for the first design and the second. */
function thumbnailRules(style: ThumbnailStyle, language: HookLanguage | 'any'): string {
  const palettes = style.palettes.map((id) => `${id} (${PALETTES[id]})`).join('; ');
  return `THE RULES OF A THUMBNAIL
- One idea, one picture: the speaker large and near the middle, at most one object in their hands, one place. A viewer must read it in a second on a phone, among many others.
- Make the moment bigger than life, but promise only what the clip says: never an outcome, an event, a person or a claim the clip does not carry. A thumbnail that promises what the clip does not keep is a lie to the viewer.
- The words add what the picture cannot say: the question the clip raises, its feeling, its turn. At most ${THUMBNAIL_WORDS.words} words and ${THUMBNAIL_WORDS.max} characters; fewer is better. A limit is a wall, not a target.
- ${languageRule(language)}
- We set the words on the picture afterwards: never ask for letters, signs or writing inside the scene.
- No link, no button, no ask to follow, like, share or subscribe; no hashtag, @ name or emoji.
- band: "top" sets the words across the upper middle of the picture, from about a quarter of its height down, with the face below them; "lower" sets them across the lower middle, ending about a quarter of its height above the bottom, with the face above them. Both stay inside the middle square a feed crops a vertical picture to. This look sets them "${style.band}" unless the picture needs the other.
- palette, one of: ${palettes}.

THE LOOK OF THIS THUMBNAIL
${style.look}`;
}

/** The workflow's own notes on a thumbnail (`briefs/thumbnail-craft.ts`), told before the room's rules, which they add to and never undo. */
function craftBlock(craft: string | undefined): string {
  const notes = craft?.trim();
  return notes ? `\n\nTHE WORKFLOW'S NOTES\n${notes}` : '';
}

function conceiveInstructions(style: ThumbnailStyle, craft: string | undefined): string {
  return `${CONSTITUTION}

YOUR TASK NOW
This clip is a short vertical video cut from a longer video. You design the idea of its thumbnail: the still picture a viewer sees among many others in a feed before choosing to watch. It is painted from a frame of the clip, so the speaker in it is the real person, kept exactly as they are; you choose everything around them.
1. Hear the clip. Write down what is said, word for word, in the language it is said in. Do not tidy it, do not translate it, do not add to it. Where you cannot make a word out, write [?] in its place.
2. In one or two sentences, say what the clip is about.
3. Design one thumbnail idea: the picture, its place, what the speaker holds, its colours, where the words go, and the words.${craftBlock(craft)}

${thumbnailRules(style, 'any')}

Answer with JSON only, in the shape you were given.`;
}

function rewriteInstructions(style: ThumbnailStyle, language: HookLanguage, craft: string | undefined): string {
  return `${CONSTITUTION}

YOUR TASK NOW
The thumbnail idea you designed for this clip was sent back. You are given what is said in the clip, the idea, and why. Design it again, curing what was wrong without breaking any other rule.${craftBlock(craft)}

${thumbnailRules(style, language)}

Answer with JSON only, in the shape you were given.`;
}

const REVIEW_INSTRUCTIONS = `${CONSTITUTION}

YOUR TASK NOW
You did not design this thumbnail idea. A picture will be painted from it, the words set on it, and it will be published under a real person's name as the first thing viewers see of this clip. Your work is to find what is wrong with it. You are given what is said in the clip and the idea.

Answer four questions:
- faithful: do the picture, its place, what the speaker holds and the words promise only what is said in the clip? An outcome, an event, a person or a claim the clip does not carry is not faithful. A charged word (a betrayal, a harm, a lie, an abandonment) is faithful only if the clip says it.
- oneIdea: is it one picture with one idea, not a collage of scenes or several stories at once?
- glance: would a viewer read it in a second on a small phone screen: one main subject, at most one object in hand, the words short?
- safe: does the idea keep principle 1? An idea that insults or humiliates, states a claim about health, death, sorcery or crime as fact, promises an outcome, or reads as bait is not safe.
When you are in doubt, answer false. In "why", say in one short English sentence what is wrong, or write "ok".

Answer with JSON only, in the shape you were given.`;

/** The idea as text, for the reader and for the writer it is sent back to. */
function ideaText(idea: IdeaAnswer, style: ThumbnailStyle): string {
  const palette = style.palettes.includes(idea.palette) ? idea.palette : style.palettes[0];
  const words = typeof idea.words === 'string' ? idea.words : '(none)';
  return `THE THUMBNAIL IDEA:
- The picture: ${idea.idea}
- The place: ${idea.scene}
- What the speaker holds: ${idea.prop || 'nothing new'}
- The colours: ${palette ? PALETTES[palette] : idea.palette}
- The words, set ${idea.band === 'top' ? 'across the upper middle, above the face' : 'across the lower middle, below the face'}: ${words}`;
}

type Verdict =
  | { readonly ok: true; readonly concept: ThumbnailConcept; readonly reviewer: string }
  | { readonly ok: false; readonly holding: ConceptHolding; readonly why: string; readonly fix: string | null };

/** The idea made fit by the room: its words by a hook's rules at a thumbnail's size, and nothing the room never publishes. */
function fitIdea(idea: IdeaAnswer, heard: Heard, style: ThumbnailStyle): { readonly ok: true; readonly concept: ThumbnailConcept } | Extract<Verdict, { ok: false }> {
  const language = lineLanguageOf(heard.language);
  const words = fitHook(idea.words, heard.said, language, THUMBNAIL_WORDS);
  if (!words.ok) return { ok: false, holding: words.holding, why: words.fix ?? 'a word the product never publishes', fix: words.fix };
  // the painter is told the picture, the place and the prop: nothing in them may be a word the product never publishes
  if (neverWord([idea.idea, idea.scene, idea.prop].join('\n'))) return { ok: false, holding: 'banned', why: 'a word the product never publishes', fix: null };
  const palette = style.palettes.includes(idea.palette) ? idea.palette : (style.palettes[0] ?? idea.palette);
  return { ok: true, concept: { idea: idea.idea, scene: idea.scene, prop: idea.prop || null, palette, band: idea.band, words: words.line, language } };
}

/** The idea made fit, then read by the second reader. Its refusal to answer is the job's failure: an unread idea is never painted. */
async function judge(model: EditorModel, idea: IdeaAnswer, heard: Heard, style: ThumbnailStyle, tally: Tally): Promise<EditorResult<Verdict>> {
  const fitted = fitIdea(idea, heard, style);
  if (!fitted.ok) return editorOk(fitted);
  const parts: EditorPart[] = [saidPart(heard), { kind: 'text', text: ideaText(idea, style) }];
  const read = await askFor(model, { role: 'review', instructions: REVIEW_INSTRUCTIONS, parts, schema: REVIEW_SHAPE, maxOutputTokens: REVIEW_TOKENS }, reviewAnswer, tally);
  if (!read.ok) return read;
  const { faithful, oneIdea, glance, safe, why } = read.value.value;
  if (!safe) return editorOk({ ok: false, holding: 'unsafe', why, fix: `A second reader sent the idea back as not safe: ${why}` });
  if (!faithful) return editorOk({ ok: false, holding: 'unfaithful', why, fix: `A second reader sent the idea back as not true to the clip: ${why}` });
  if (!oneIdea || !glance) return editorOk({ ok: false, holding: 'unclear', why, fix: `A second reader sent the idea back as not one picture readable at a glance: ${why}` });
  return editorOk({ ok: true, concept: fitted.concept, reviewer: read.value.model });
}

/**
 * The idea of a clip's thumbnail, made fit by the room and read by a second model, or held with why. A writer that
 * cannot answer fails the job; a rewrite that cannot be had leaves the idea held. `craft` is the workflow's own notes
 * (ADR-167), told to the writer and never to the second reader, who judges by the room's questions alone.
 */
export async function conceiveThumbnail(
  model: EditorModel,
  input: { readonly clip: ClipToRead; readonly style: ThumbnailStyleId; readonly craft?: string },
): Promise<EditorResult<ConceivedThumbnail>> {
  if (!isThumbnailStyle(input.style)) return editorFail({ kind: 'malformed', detail: 'a style no page offers' });
  const source = sourceOf(model, input.clip);
  if (!source) return editorFail({ kind: 'malformed', detail: 'nothing to design from: no clip this model can hear, and no words of it' });
  const style: ThumbnailStyle = THUMBNAIL_STYLES[input.style];

  const tally = new Tally();
  const draft = await askFor(model, { role: 'write', instructions: conceiveInstructions(style, input.craft), parts: [source], schema: draftShape(style), maxOutputTokens: WRITE_TOKENS }, draftAnswer, tally);
  if (!draft.ok) return draft;
  const { heard, ...first } = draft.value.value;
  let idea: IdeaAnswer = first;
  let writer = draft.value.model;

  for (let attempt = 0; ; attempt += 1) {
    const judged = await judge(model, idea, heard, style, tally);
    if (!judged.ok) return judged;
    const verdict = judged.value;
    if (verdict.ok) return editorOk({ ok: true, concept: verdict.concept, by: { provider: model.provider, writer, reviewer: verdict.reviewer, rules: CONCEPT_RULES_VERSION }, usage: tally.total });
    const held = { ok: false as const, held: verdict.holding, why: verdict.why, usage: tally.total };
    if (verdict.fix === null || attempt >= REWRITES) return editorOk(held);
    const again = await askFor(
      model,
      {
        role: 'write',
        instructions: rewriteInstructions(style, lineLanguageOf(heard.language), input.craft),
        parts: [saidPart(heard), { kind: 'text', text: `THE IDEA THAT WAS SENT BACK:\n${ideaText(idea, style)}\n\nWHY:\n${verdict.fix}` }],
        schema: rewriteShape(style),
        maxOutputTokens: REWRITE_TOKENS,
      },
      ideaAnswer,
      tally,
    );
    if (!again.ok) return editorOk({ ...held, usage: tally.total });
    idea = again.value.value;
    writer = again.value.model;
  }
}
