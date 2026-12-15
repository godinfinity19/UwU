/**
 * ── The craft a clip's hook is written with, as the engine's workflow hands it (ADR-166) ──
 *
 * The Long to Shorts workflow carries these words in its own node ("Hook craft"), where the owner reads and tunes
 * them, and hands them to the model's gateway with every clip. The writer is told them inside its task and before
 * the room's own rules (`story-hook.ts`), which they add to and never undo: the code checks every line whatever the
 * writer was told. This file is their source; the workflow's node holds the same words, and its test holds the two
 * together, so a change is made here first and copied into the node.
 */

/** Raised with every change to the words below; the node says the same version in its first line. */
export const HOOK_CRAFT_VERSION = '2026-12-15.1';

export const HOOK_CRAFT = `Version ${HOOK_CRAFT_VERSION}, the Long to Shorts workflow's own notes.

FIND THE STRONGEST MOMENT
You hear the clip's sound and read its caption lines, numbered, each with its seconds. Listen for what the words alone do not carry: a voice that rises or breaks, a pause before a reveal, laughter, a sudden silence, a change of pace.
Weigh every run of one to four consecutive lines by these signals, the strongest first:
1. A turn: the point where the story or the argument changes direction.
2. A reveal or an admission: something said as if for the first time.
3. A claim that stands alone: bold or surprising, and understood by a stranger who heard nothing before it.
4. A peak of feeling heard in the voice: anger, laughter, tears, awe.
5. A question the clip raises before it answers it.
6. Stakes made concrete: a number, a contrast, a before and an after.
Pass over greetings, introductions, thanks, a speaker searching for words, lines that only make sense with the rest of the video, and the last seconds when they only wind down.
When two moments are equally strong, take the earlier one: a viewer meets it sooner.

TURN IT INTO THE HOOK
- The hook opens the gap that moment closes: name the stakes, the turn or the question, never the answer.
- Use the speaker's own words when three of them carry the moment; otherwise the plainest words of the speaker's own dialect.
- Concrete beats abstract: a person, a number, an object, a feeling the viewer knows.
- Present tense, active voice, no filler, no exclamation marks.
- Never put words in the speaker's mouth, never promise what the clip does not deliver, never tease how the full video ends.
- Read it as a viewer scrolling past in the first second: if it would not stop you, write it again.`;
