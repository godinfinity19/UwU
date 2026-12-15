/**
 * ── The craft a clip's thumbnail is designed and painted with, as the engine's workflow hands it (ADR-167) ──
 *
 * The Long to Shorts workflow carries these words in its own node ("Thumbnail craft"), where the owner reads and
 * tunes them, and hands them to the model's gateway with every clip: the idea's craft to the writer that designs the
 * idea, the picture's craft to the painter. The writer is told them inside its task, before the room's rules of a
 * thumbnail (`thumbnail/concept.ts`); the painter after the faces and the idea, before the look's rules
 * (`thumbnail/paint.ts`). They add to those rules and never undo them: the faces are kept, no letter is painted, and
 * the code checks the words and compares the picture with its frame whatever a model was told. This
 * file is their source; the workflow's node holds the same words, and its test holds the two together, so a change
 * is made here first and copied into the node.
 */

/** Raised with every change to the words below; the node says the same version. */
export const THUMBNAIL_CRAFT_VERSION = '2026-12-15.1';

export const THUMBNAIL_IDEA_CRAFT = `Version ${THUMBNAIL_CRAFT_VERSION}, the Long to Shorts workflow's own notes on a thumbnail's idea.

FIND THE PICTURE IN THE CLIP
Listen for the clip's strongest moment, as a hook is found: a turn, a reveal or an admission, a claim that stands alone, a peak of feeling heard in the voice, a question raised before it is answered, stakes made concrete. The feeling the speaker has at that moment is the face the thumbnail shows; its stakes are the place around them.

ONE IDEA A VIEWER READS IN A SECOND
- The picture asks the question the clip answers: it opens a gap and never closes it. Show the stakes, the turn or the question, never the answer or the ending.
- One subject, the speaker, large. At most one object in their hands, chosen because the clip talks about it or what it stands for. One place.
- Make the moment bigger than life with the place, the light and the scale, never with a claim: everything shown is said in the clip or is only its setting.
- The expression must match what the voice feels at the peak; a calm talk never gets a shocked face.

THE WORDS
- Two to four words that add what the picture cannot say: the question, the turn, the stakes. Never words that describe what the picture already shows.
- The speaker's own words when three of them carry the moment, in the speaker's own dialect; otherwise the plainest words a viewer knows.
- Concrete beats abstract: a person, a number, an object, a feeling.

COLOUR AND PLACE
- Choose the palette whose mood is the clip's mood: warm for a confession or a memory, deep and cool for a warning or a mystery, rich red and gold for a fight or a high stake, soft and light for hope.
- Put the words where the picture is calm: across the top when the face sits low, low when the face sits high.

Read the idea back as a stranger scrolling past: if it does not make you want the answer, design it again.`;

export const THUMBNAIL_PICTURE_CRAFT = `Version ${THUMBNAIL_CRAFT_VERSION}, the Long to Shorts workflow's own notes on a thumbnail's picture.

THE SUBJECT
- The speaker is the brightest, sharpest and most saturated thing in the picture; the place behind is a little darker and softer, so the face reads first on a small screen.
- Light the face with one soft key light from the side the speaker faces, a gentle fill, and a rim light that separates hair and shoulders from the background. A catch light in the eyes.
- Natural skin with its own texture: no plastic smoothing, no glow on the skin, no change to the face.

DEPTH AND COMPOSITION
- Three planes: an element of the place close to the camera and out of focus, the speaker sharp, the place behind with haze and depth of field.
- The speaker large and centred across, the eyes clear; nothing important at the very edges, where a feed crops.
- Keep the band where the words will be set smooth, dark and out of focus: an even area with no detail that competes with letters.

COLOUR AND FINISH
- One dominant colour family, one supporting, one small accent; rich contrast with deep shadows and clean highlights, never muddy midtones.
- A photographic, cinematic finish, sharp where the eye lands, like a still from a film's poster.
- Nothing that reads as text: no letters, numbers, signs, screens with writing, logos, frames or borders.`;
