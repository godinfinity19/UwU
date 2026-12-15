import { paintCompared, type PaintedCover } from '../cover';
import { editorFail, type EditorModel, type EditorResult, type PictureType } from '../port';
import type { ThumbnailConcept } from './concept';
import { isThumbnailStyle, PALETTES, THUMBNAIL_STYLES, type ThumbnailStyle, type ThumbnailStyleId } from './styles';

/**
 * ── The scene of a clip's creative thumbnail (ADR-161) ─────────────────────
 *
 * The second ask: the painter paints the idea (`concept.ts`) around the people of one frame of the clip, told the
 * faces before anything else, then the idea, then the house look, and to leave calm the band our typesetter sets the
 * words in. The painter is never told the words: a letter it paints is a fault the reader sends back. The picture is
 * compared with its frame by a model that painted nothing, by the very loop the cinematic cover is (`paintCompared`),
 * so the two cannot keep a face by two rules.
 *
 * What differs from the cinematic cover, on purpose: the arms and hands may move to hold the one object the idea names,
 * and a dark, faceless silhouette far behind the speaker may belong to the place. A face that can be seen is a person,
 * and none may be added. The concept is taken as the idea's own job handed it: a page that sends one in must hand back
 * what that job made, sealed, never words of its own (the server action's work).
 */

/** A change to what the painter or the reader is told here: raise it with the change. */
export const THUMBNAIL_RULES_VERSION = '2026-12-15.1';

const FACES = `KEEP EVERY FACE. This rule comes before every other.
- Every person in the frame stays exactly who they are: the same face shape and proportions, the same eyes, eyebrows, nose, mouth, teeth, jaw, ears, skin tone and its texture, age, hairline, hair, beard and expression.
- Never beautify, slim, smooth, de-age or age a face, never change its skin tone, never redraw a feature. Do not add any person whose face can be seen, and do not remove anyone.
- Keep each person's clothes.`;

/** What the reader is told besides its questions: the one figure the look may add is not a person added. */
const SILHOUETTE_NOTE =
  'The cover may add one dark, faceless silhouette far behind the people, as part of the place: that is not a person added. Any figure whose face can be seen counts as a person.';

function handsOf(concept: ThumbnailConcept): string {
  return concept.prop
    ? `- The arms and hands may move only to hold ${concept.prop}, naturally, with five fingers on every hand. Everything else about each person's pose stays as it is.`
    : "- Keep each person's pose.";
}

/**
 * Where the face and the calm band go, inside the middle square a feed crops a vertical picture to (rows 420 to 1500
 * of 1920 on Instagram's grid): the words are set there afterwards by the media service (`clips/thumb.py`), at the
 * same parts of the height. A change here is a change there.
 */
function bandOf(concept: ThumbnailConcept): { readonly face: string; readonly calm: string } {
  return concept.band === 'top'
    ? {
        face: "Keep the speaker large, their face a little below the middle of the picture, between about half and two thirds of its height.",
        calm: "Leave the band from about a quarter to about two fifths of the picture's height, across its whole width, calm, smooth, out of focus and a little darker, with nothing important in it: words will be set there afterwards.",
      }
    : {
        face: "Keep the speaker large, their face a little above the middle of the picture, between about a quarter and two fifths of its height.",
        calm: "Leave the band from about three fifths to about three quarters of the picture's height, across its whole width, calm, smooth, out of focus and a little darker, with nothing important in it: words will be set there afterwards.",
      };
}

/** The workflow's own notes on the picture (`briefs/thumbnail-craft.ts`), told after the faces and the idea and before the look's rules, which they never undo. */
function craftBlock(craft: string | undefined): string {
  const notes = craft?.trim();
  return notes ? `\n\nTHE WORKFLOW'S NOTES\n${notes}` : '';
}

/** What the painter is told: the faces, the idea, the look. The same words whoever sits in the seat. */
function thumbnailBrief(concept: ThumbnailConcept, style: ThumbnailStyle, craft: string | undefined): string {
  const band = bandOf(concept);
  return `Make a professional, eye-catching thumbnail for a vertical video, 9:16, from this frame of it: the still picture a viewer sees among many others in a feed. One idea, readable in a second, bigger than life.

${FACES}
${handsOf(concept)}

THE IDEA
- ${concept.idea}
- The place: ${concept.scene}
- ${concept.prop ? `The speaker holds ${concept.prop}.` : 'The speaker holds nothing new.'}
- The colours: ${PALETTES[concept.palette]}.${craftBlock(craft)}

THE LOOK
- ${style.look}
- Three planes of depth: a few elements of the place in front of the speaker, softly out of focus; the speaker sharp in the middle; the place behind with depth, haze and light.
- Light the speaker as part of the place: a soft key light on the face, a rim light that lifts them from the background, a natural skin tone. Rich contrast and saturated colour, with a gentle vignette.
- ${band.face}
- ${band.calm}
- Keep the top fifth and the bottom fifth of the picture free of anything important: the platforms lay their names and buttons there.
- Never add any letter, digit, logo, watermark, caption, sign, frame or border.`;
}

/**
 * A clip's thumbnail scene painted from one frame, compared with that frame by a model that painted nothing, or held
 * when it was sent back twice. Its refusal to answer is the job's failure: a scene nobody compared is never handed back.
 * `craft` is the workflow's own notes on the picture (ADR-167), told to the painter and never to the reader.
 */
export async function paintThumbnailScene(
  model: EditorModel,
  input: { readonly frame: Uint8Array; readonly type: PictureType; readonly concept: ThumbnailConcept; readonly style: ThumbnailStyleId; readonly craft?: string },
): Promise<EditorResult<PaintedCover>> {
  if (!isThumbnailStyle(input.style)) return editorFail({ kind: 'malformed', detail: 'a style no page offers' });
  const brief = { brief: thumbnailBrief(input.concept, THUMBNAIL_STYLES[input.style], input.craft), rules: THUMBNAIL_RULES_VERSION, readerNote: SILHOUETTE_NOTE };
  return paintCompared(model, { frame: input.frame, type: input.type, brief });
}
