import 'server-only';

import { z } from 'zod';

import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption';
import { HOOK_LANGUAGES } from '@/lib/editor/hook-fit';
import { editorFor } from '@/lib/editor/router';
import { tellWriterRefused } from '@/lib/editor/telling';
import { conceiveThumbnail, THUMBNAIL_WORDS, type ThumbnailConcept } from '@/lib/editor/thumbnail/concept';
import { paintThumbnailScene } from '@/lib/editor/thumbnail/paint';
import { isThumbnailStyle, PALETTES, THUMBNAIL_STYLES, type Palette, type ThumbnailStyleId } from '@/lib/editor/thumbnail/styles';
import { CLIPS_PER_RUN_MAX } from '@/lib/templates/content-repost/limits';

import { craftOf, refused, soundOf, type GatewayAnswer } from './answer';
import type { ModelPass } from './pass';

/**
 * ── A clip's thumbnail, the gateway's second and third shapes (ADR-167) ─────
 *
 * The workflow asks twice a clip. `idea`: the clip's sound, the craft its "Thumbnail craft" node designs ideas with,
 * and the look; the writer hears the clip and designs one idea, the room makes its words fit and a second model reads
 * it (`conceiveThumbnail`). The answer carries the idea in clear, for the workflow to show, and sealed with the
 * platform's encryption key for this pass and this clip, so the painter paints only an idea the room made: a pass is
 * an allowance on the platform's own key (ADR-150), never a brush for any picture an engine describes. `scene`: that
 * seal, a frame of the clip at its presenter's best moment (`clip-<n>-frame.jpg`) and the craft it paints with; the
 * painter paints the idea around the frame's people and a model that painted nothing compares the two
 * (`paintThumbnailScene`). The media service beside the engine sends the frame and keeps the answer, the scene itself,
 * with its run, so no picture passes through the engine (`uwu_media/asking.py`); the workflow gives it the idea's words,
 * band and lettering to set on it (`clips/thumb.py`). A scene the room held is answered 422 with why. Nothing is kept: the sound, the frame and the scene are held for the one answer,
 * and the log keeps no word of the clip.
 */

/** A frame of a clip at its full width is a few hundred kilobytes (`poster.take`, quality 3). */
export const FRAME_MAX_BYTES = 4 * 1024 * 1024;
/** Far longer than a sealed idea, which is about a kilobyte. */
const SEALED_MAX = 6000;

const clipNumber = z.coerce.number().int().min(1).max(CLIPS_PER_RUN_MAX);
const PALETTE_IDS = Object.keys(PALETTES) as [Palette, ...Palette[]];
const conceptShape = z.object({
  idea: z.string().min(1).max(400),
  scene: z.string().min(1).max(400),
  prop: z.string().max(160).nullable(),
  palette: z.enum(PALETTE_IDS),
  band: z.enum(['top', 'lower']),
  words: z.string().min(1).max(THUMBNAIL_WORDS.max),
  language: z.enum(HOOK_LANGUAGES),
});
const sealShape = z.object({ v: z.literal(1), pass: z.guid(), n: z.number().int(), style: z.string(), concept: conceptShape });

type Sealed = { readonly style: ThumbnailStyleId; readonly concept: ThumbnailConcept };

/** The clip a request names, one to nine, or null. */
function numberOf(form: FormData): number | null {
  const n = clipNumber.safeParse(form.get('n'));
  return n.success ? n.data : null;
}

/** The look a request names, the story picture when it names none, or null for a look no workflow offers. */
function styleOf(form: FormData): ThumbnailStyleId | null {
  const style = form.get('style') ?? 'story';
  return isThumbnailStyle(style) ? style : null;
}

/** The idea sealed for one pass and one clip: only the gateway that designed it opens it. */
function seal(pass: ModelPass, n: number, style: ThumbnailStyleId, concept: ThumbnailConcept): string {
  return encryptSecret(JSON.stringify({ v: 1, pass: pass.id, n, style, concept }));
}

/** The idea a request carried sealed, or null for one that is not ours, is damaged, or is another pass's or clip's. */
function unseal(sealed: unknown, pass: ModelPass, n: number): Sealed | null {
  if (typeof sealed !== 'string' || sealed === '' || sealed.length > SEALED_MAX) return null;
  let opened: unknown;
  try {
    opened = JSON.parse(decryptSecret(sealed));
  } catch {
    return null;
  }
  const read = sealShape.safeParse(opened);
  if (!read.success || read.data.pass !== pass.id || read.data.n !== n || !isThumbnailStyle(read.data.style)) return null;
  return { style: read.data.style, concept: read.data.concept };
}

/** A JPEG file by its first bytes. */
const isJpeg = (bytes: Uint8Array): boolean => bytes.byteLength > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/** One clip's thumbnail idea, asked for by its run's workflow under a pass the gateway has opened. */
export async function answerIdea(form: FormData, pass: ModelPass): Promise<GatewayAnswer> {
  const n = numberOf(form);
  if (n === null) return refused(400, 'n');
  const sound = await soundOf(form);
  if (!sound) return refused(400, 'sound');
  const craft = craftOf(form);
  if (craft === null) return refused(400, 'craft');
  const style = styleOf(form);
  if (!style) return refused(400, 'style');

  const model = await editorFor(pass.org);
  if (!model) return refused(503, 'seat');
  const conceived = await conceiveThumbnail(model, { clip: { sound }, style, craft });
  if (!conceived.ok) {
    tellWriterRefused(`[engine-model] clip ${n}: the idea's writer did not answer`, conceived.error);
    return refused(502, 'model');
  }
  const done = conceived.value;
  console.warn(`[engine-model] clip ${n}: ${done.ok ? 'a thumbnail idea' : `no thumbnail idea (held: ${done.held})`}, ${done.usage.input} tokens in, ${done.usage.output} out`);
  if (!done.ok) return { status: 200, body: { n, ok: false, held: done.held, why: done.why } };
  const lettering = THUMBNAIL_STYLES[style].lettering;
  return { status: 200, body: { n, ok: true, ...done.concept, style, lettering, seal: seal(pass, n, style, done.concept) } };
}

/** One clip's thumbnail scene, painted from a sealed idea and a frame of the clip. */
export async function answerScene(form: FormData, pass: ModelPass): Promise<GatewayAnswer> {
  const n = numberOf(form);
  if (n === null) return refused(400, 'n');
  const sealed = unseal(form.get('seal'), pass, n);
  if (!sealed) return refused(400, 'seal');
  const frame = form.get('frame');
  if (!(frame instanceof Blob) || frame.size > FRAME_MAX_BYTES) return refused(400, 'frame');
  const bytes = new Uint8Array(await frame.arrayBuffer());
  if (!isJpeg(bytes)) return refused(400, 'frame');
  const craft = craftOf(form);
  if (craft === null) return refused(400, 'craft');

  const model = await editorFor(pass.org);
  if (!model) return refused(503, 'seat');
  const painted = await paintThumbnailScene(model, { frame: bytes, type: 'image/jpeg', concept: sealed.concept, style: sealed.style, craft });
  if (!painted.ok) {
    tellWriterRefused(`[engine-model] clip ${n}: the painter did not answer`, painted.error);
    return refused(502, 'model');
  }
  const scene = painted.value;
  console.warn(`[engine-model] clip ${n}: ${scene.ok ? 'a thumbnail scene' : `no thumbnail scene (held: ${scene.held})`}, ${scene.paintings} painted`);
  if (!scene.ok) return { status: 422, body: { n, ok: false, held: scene.held, why: scene.why } };
  return { status: 200, picture: { bytes: scene.bytes, type: scene.type } };
}
