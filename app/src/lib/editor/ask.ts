import { z } from 'zod';

import { editorFail, editorOk, type EditorAnswer, type EditorAsk, type EditorModel, type EditorPart, type EditorResult, type EditorUsage, type JsonSchema } from './port';

/**
 * ── How the room asks the seat, whatever the job (ADR-137) ──────────────────
 *
 * The parts every job of the editor shares: what it is given to write from, how one ask is made and its answer read
 * with the room's own schema, what the model heard, and what the asks of one job have cost. A clip's words
 * (`write-words.ts`) and a story's hook (`story-hook.ts`) are two jobs built on them, so the two cannot drift apart
 * in how they read a model.
 */

/**
 * A clip to write for: its bytes for a model that hears, or its sound alone as the media service lends it (Ogg
 * Opus, ADR-166), and its words for one that does not. Any of them is enough.
 */
export type ClipToRead = { readonly bytes?: Uint8Array; readonly sound?: Uint8Array; readonly words?: string };

/** The longest transcript kept: about an hour of speech, far beyond a clip. */
const SAID_MAX = 120_000;
const LANGUAGE_TAG = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8}){0,2}$/;

/** What the model heard in a clip, as the room reads it. */
export const heardAnswer = z.object({ language: z.string().max(40), said: z.string().max(SAID_MAX), about: z.string().max(4000) });
export type Heard = z.infer<typeof heardAnswer>;

/** The same, as the model is asked for it. */
export const HEARD_SHAPE: JsonSchema = {
  type: 'object',
  properties: {
    language: { type: 'string', description: 'The language and region spoken, as a BCP 47 tag: ar-EG, ar-SA, en-US.' },
    said: { type: 'string', description: 'Everything said in the clip, word for word, in its own language.' },
    about: { type: 'string', description: 'One or two sentences: what the clip is about.' },
  },
  required: ['language', 'said', 'about'],
};

/** The language the model heard as a BCP 47 tag, or `und` when it named none that can be read as one. */
export function languageOf(heard: Heard): string {
  const tag = heard.language.trim();
  return LANGUAGE_TAG.test(tag) ? tag : 'und';
}

/** What every ask of one job has cost, added up. */
export class Tally {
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
export async function askFor<T>(model: EditorModel, ask: EditorAsk, schema: z.ZodType<T>, tally: Tally): Promise<EditorResult<{ readonly value: T; readonly model: string }>> {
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

/**
 * What the model is given to write from: the clip itself when it hears and there is one, else the clip's sound when
 * it hears and there is one, the clip's words otherwise.
 */
export function sourceOf(model: EditorModel, clip: ClipToRead): EditorPart | null {
  if (model.hears && clip.bytes && clip.bytes.byteLength > 0) return { kind: 'clip', bytes: clip.bytes };
  if (model.hears && clip.sound && clip.sound.byteLength > 0) return { kind: 'sound', bytes: clip.sound, type: 'audio/ogg' };
  const words = clip.words?.trim();
  return words ? { kind: 'text', text: `WHAT IS SAID IN THE CLIP, word for word:\n${words}` } : null;
}

/** What was heard, as a later ask of the same job is given it: the clip is never sent a second time. */
export function saidPart(heard: Heard, noun: 'CLIP' | 'STORY' = 'CLIP'): EditorPart {
  return { kind: 'text', text: `WHAT IS SAID IN THE ${noun}, word for word (language: ${heard.language}):\n${heard.said || '(nothing is said)'}\n\nWHAT THE ${noun} IS ABOUT:\n${heard.about}` };
}
