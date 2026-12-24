import { z } from 'zod';

import { askFor, Tally } from './ask';
import { editorFail, editorOk, type EditorModel, type EditorPart, type EditorResult, type EditorUsage, type JsonSchema, type PictureType } from './port';

/**
 * ── A clip's cinematic cover, made in the editor's room (ADR-151) ───────────
 *
 * The owner's order of 2026-12-05: the cover is taken from the moment the speaker smiles, the speaker is cut out and
 * set in a new scene with cinematic light, effects and a retouch, and no face is ever changed. Three asks, each its
 * own job:
 *  1. the review model watches the clip's small copy and names the moment (`chooseCoverMoment`): the time, whether the
 *     speaker smiles there, and whether a face is in view at all. The page draws that frame from the clip it plays;
 *  2. the painter paints the cover from that frame (`paintCinematicCover`), told before anything else that every face
 *     stays as it is;
 *  3. the review model, which painted nothing, puts the frame and the cover side by side and says whether every face
 *     is the same person's and unbroken, and whether a letter crept in. A cover it sends back is painted once more
 *     with why; sent back twice, it is held, and the page offers the frame itself.
 *
 * No model is trusted with the rule that matters most: the likeness is read by another model, and a cover nobody
 * compared with its frame never reaches a page. The clip is all of a customer's that leaves (ADR-138): its small copy
 * for the moment, one frame of it for the cover.
 */

/** A change to what the painter or the readers are told here: raise it with the change. */
export const COVER_RULES_VERSION = '2026-12-05.1';

/** The largest frame a cover is painted from: a full-height frame of a clip, as the window draws it, is far smaller. */
export const COVER_FRAME_MAX_BYTES = 1024 * 1024;
/** How many covers are painted for one ask: the first, and one more with why when the first is sent back. */
const PAINT_ATTEMPTS = 2;
const MOMENT_TOKENS = 4096;
const LIKENESS_TOKENS = 2048;
/** How far before its end a moment may sit: a frame drawn at the very last instant is often the next scene's. */
const END_MARGIN_SECONDS = 0.25;

/** The moment a cover is painted from, as the room read it from the clip. */
export type CoverMoment = {
  /** milliseconds from the clip's start, inside the clip */
  readonly atMs: number;
  /** whether a face is in view anywhere in the clip: without one there is nobody to keep, and nothing to paint */
  readonly face: boolean;
  /** whether the speaker smiles at that moment, or it is only the clearest one of their face */
  readonly smiling: boolean;
  readonly usage: EditorUsage;
};

/** Why a painted cover did not reach the page: it was compared with its frame and sent back each time. */
export type CoverHolding = 'likeness';

/** `paintings`: how many pictures were painted for it, one or two: what it cost is read from the log by them (W-187). */
export type PaintedCover =
  | { readonly ok: true; readonly bytes: Uint8Array; readonly type: PictureType; readonly painter: string; readonly reviewer: string; readonly rules: string; readonly paintings: number }
  | { readonly ok: false; readonly held: CoverHolding; readonly why: string; readonly paintings: number };

const MOMENT_SHAPE: JsonSchema = {
  type: 'object',
  properties: {
    at: { type: 'number', description: 'Seconds from the start of the clip, with one decimal.' },
    face: { type: 'boolean' },
    smiling: { type: 'boolean' },
    why: { type: 'string' },
  },
  required: ['at', 'face', 'smiling', 'why'],
};

/** A moment read to one decimal may round a little past a clip's last frame; anything further is not in the clip. */
const ROUNDING_SECONDS = 0.5;

/** The moment's answer, its time held inside the clip: an answer past the end is asked for again once (`askFor`). */
const momentAnswer = (seconds: number) =>
  z.object({ at: z.number().finite().min(0).max(seconds + ROUNDING_SECONDS), face: z.boolean(), smiling: z.boolean(), why: z.string().max(600) });

const LIKENESS_SHAPE: JsonSchema = {
  type: 'object',
  properties: { same: { type: 'boolean' }, distorted: { type: 'boolean' }, words: { type: 'boolean' }, why: { type: 'string' } },
  required: ['same', 'distorted', 'words', 'why'],
};
const likenessAnswer = z.object({ same: z.boolean(), distorted: z.boolean(), words: z.boolean(), why: z.string().max(600) });

function momentInstructions(seconds: number): string {
  return `You are watching a vertical video clip of ${seconds.toFixed(1)} seconds. Its cover will be painted from one frame of it.

Find the frame for the cover:
- The main speaker's face is fully in view, turned toward the camera, in focus, eyes open, and smiling a real smile: lips closed or teeth showing, never caught mid-word with the mouth half open.
- Choose a smile that is held for at least a second, and give the time in the middle of it, so the frame drawn there does not catch a blink.
- When the speaker never smiles, choose the moment their face is clearest and warmest, and answer smiling false.
- When no face is in view anywhere in the clip, answer face false.
Give the time in seconds from the start of the clip, with one decimal, between 0 and ${seconds.toFixed(1)}. In "why", say in one short English sentence what is in the frame you chose.

Answer with JSON only, in the shape you were given.`;
}

/** What the painter is told: the faces first, then the cover. The same words whoever sits in the seat. */
const CINEMATIC_BRIEF = `Make a professional cinematic cover for a vertical video, 9:16, from this frame of it.

KEEP EVERY FACE. This rule comes before every other.
- Every person in the frame stays exactly who they are: the same face shape and proportions, the same eyes, eyebrows, nose, mouth, teeth, jaw, ears, skin tone and its texture, age, hairline, hair, beard and expression.
- Never beautify, slim, smooth, de-age or age a face, never change its skin tone, never redraw a feature. Do not add anyone, and do not remove anyone.
- Keep each person's clothes and pose. Only the light on them may change.

THE COVER
- Cut every person out cleanly, with precise edges around the hair, and set them in a new scene that suits the feeling of the moment: a cinematic background with depth of field, atmospheric light, and a little haze or light rays where they belong.
- Light the people so they belong to the new scene: a soft key light on the face, a rim light that lifts them from the background. Grade the whole picture with rich, natural contrast and colour.
- Retouch the quality of the picture only: noise, sharpness, colour, the light on the skin. Never the shape of a face.
- Keep the speaker large, their face in the upper middle of the picture, and leave the top and the bottom calm: the platforms lay their own words and buttons there.
- Never add any letter, digit, logo, watermark, caption, frame or border.`;

const LIKENESS_QUESTIONS = `You painted nothing here. You are given two pictures: THE FRAME, taken from a video, and THE COVER, painted from that frame for the video's cover. The cover changes the background, the light and the colour on purpose, and that is not what you judge. Your work is to find what is wrong with the people in it.

Answer three questions:
- same: is every person in the cover plainly the same person as in the frame: the same face shape and proportions, eyes, nose, mouth, teeth, jaw, skin tone, age, hairline, hair and beard? A face that was beautified, slimmed, made younger or older, given another skin tone, or turned into someone who only looks alike is not the same. A person added or removed is not the same.
- distorted: does any face, hand or body in the cover show a flaw of painting: a warped or doubled feature, eyes that do not match, melted or plastic skin, broken teeth, an extra or missing finger, a body bent in a way a body cannot bend?
- words: does the cover hold any letter, digit, logo, watermark, caption, frame or border?
When you are in doubt, answer same false, distorted true and words true. In "why", say in one short English sentence what is wrong, or write "ok".`;
const LIKENESS_ANSWER = 'Answer with JSON only, in the shape you were given.';

/** What the reader that painted nothing is told: the same questions for every picture, and a brief's own note when it has one. */
const likenessInstructions = (note?: string): string => (note ? `${LIKENESS_QUESTIONS}\n${note}\n\n${LIKENESS_ANSWER}` : `${LIKENESS_QUESTIONS}\n\n${LIKENESS_ANSWER}`);

/** What the painter is told when its first cover was sent back: the same brief, and why. */
const againBrief = (brief: string, why: string): string => `${brief}

A first cover painted from this frame was sent back by a reader who compared it with the frame: ${why}
Paint it again, and keep every face exactly as it is in the frame.`;

/**
 * What a painting from a frame is told, the version of those words kept with the picture it paints, and what the
 * reader that compares them is told besides its questions, when the brief asks for something those questions would
 * otherwise send back.
 */
export type PaintBrief = { readonly brief: string; readonly rules: string; readonly readerNote?: string };

/**
 * The moment a clip's cover is painted from: the review model watches the clip's small copy and names it. A seat that
 * cannot watch a clip cannot choose one, and says so as a refusal the page reads as "not available".
 */
export async function chooseCoverMoment(model: EditorModel, input: { readonly clip: Uint8Array; readonly seconds: number }): Promise<EditorResult<CoverMoment>> {
  if (!model.hears) return editorFail({ kind: 'forbidden', detail: 'this seat cannot watch a clip' });
  if (input.clip.byteLength === 0 || !Number.isFinite(input.seconds) || input.seconds <= 0) return editorFail({ kind: 'malformed', detail: 'no clip to watch' });
  const tally = new Tally();
  const latest = Math.max(input.seconds - END_MARGIN_SECONDS, 0);
  const answer = await askFor(
    model,
    { role: 'review', instructions: momentInstructions(input.seconds), parts: [{ kind: 'clip', bytes: input.clip }], schema: MOMENT_SHAPE, maxOutputTokens: MOMENT_TOKENS },
    momentAnswer(input.seconds),
    tally,
  );
  if (!answer.ok) return answer;
  const { at, face, smiling } = answer.value.value;
  return editorOk({ atMs: Math.round(Math.min(at, latest) * 1000), face, smiling: face && smiling, usage: tally.total });
}

/** The frame and the cover side by side, as the reader that painted nothing compares them. */
function sideBySide(frame: EditorPart, cover: EditorPart): readonly EditorPart[] {
  return [{ kind: 'text', text: 'THE FRAME:' }, frame, { kind: 'text', text: 'THE COVER:' }, cover];
}

/**
 * A cinematic cover painted from one frame of a clip, compared with that frame by a model that painted nothing. Its
 * refusal to answer is the job's failure: a cover nobody compared is never handed back.
 */
export async function paintCinematicCover(model: EditorModel, input: { readonly frame: Uint8Array; readonly type: PictureType }): Promise<EditorResult<PaintedCover>> {
  return paintCompared(model, { ...input, brief: { brief: CINEMATIC_BRIEF, rules: COVER_RULES_VERSION } });
}

/**
 * A picture painted from one frame of a clip under the brief given, and compared with that frame by a model that
 * painted nothing: the cinematic cover's loop and the creative thumbnail's (ADR-161), so the two can never keep a
 * face by two different rules. One more painting with why when the first is sent back, then held.
 */
export async function paintCompared(
  model: EditorModel,
  input: { readonly frame: Uint8Array; readonly type: PictureType; readonly brief: PaintBrief },
): Promise<EditorResult<PaintedCover>> {
  if (!model.paint) return editorFail({ kind: 'forbidden', detail: 'this seat cannot paint' });
  const frame: EditorPart = { kind: 'picture', bytes: input.frame, type: input.type };
  const tally = new Tally();
  let why = 'no cover was painted';
  for (let attempt = 0; attempt < PAINT_ATTEMPTS; attempt += 1) {
    const painted = await model.paint({ instructions: attempt === 0 ? input.brief.brief : againBrief(input.brief.brief, why), parts: [frame], aspect: '9:16' });
    if (!painted.ok) return painted;
    const cover: EditorPart = { kind: 'picture', bytes: painted.value.bytes, type: painted.value.type };
    const read = await askFor(
      model,
      { role: 'review', instructions: likenessInstructions(input.brief.readerNote), parts: sideBySide(frame, cover), schema: LIKENESS_SHAPE, maxOutputTokens: LIKENESS_TOKENS },
      likenessAnswer,
      tally,
    );
    if (!read.ok) return read;
    const verdict = read.value.value;
    if (verdict.same && !verdict.distorted && !verdict.words) {
      return editorOk({ ok: true, bytes: painted.value.bytes, type: painted.value.type, painter: painted.value.model, reviewer: read.value.model, rules: input.brief.rules, paintings: attempt + 1 });
    }
    why = verdict.why;
  }
  return editorOk({ ok: false, held: 'likeness', why, paintings: PAINT_ATTEMPTS });
}
