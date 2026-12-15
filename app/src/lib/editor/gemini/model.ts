import 'server-only';

import { imageTypeOf } from '@/lib/publishing/images';

import { editorFail, editorOk, type EditorAnswer, type EditorAsk, type EditorError, type EditorModel, type EditorPart, type EditorResult, type PaintAsk, type Painted, type PictureType, type SoundType } from '../port';
import { dropClip, putClip, type HeardFile, type Wait } from './files';
import { geminiJson, interactionAnswer, interactionFailure, INTERACTIONS_URL, jsonOf, outputImage, outputText, PAINTED_ANSWER_MAX_BYTES, usageOf, type Fetch } from './interactions';
import { GEMINI_API_REVISION, GEMINI_IMAGE_MODEL, GEMINI_IMAGE_SIZE, GEMINI_MODELS, GEMINI_THINKING } from './models';

/**
 * ── Gemini in the editor's seat, on the platform's own key (ADR-137, ADR-150) ──
 *
 * The adapter and nothing else: it turns an ask of the port into Google's request and Google's answer into the
 * port's. It knows no principle, no platform and no rule of the room. When the product's own model is served, a
 * second file like this one takes the seat (`router.ts`) and this one is deleted.
 *
 * A clip the model is to hear is uploaded, heard once and deleted; a picture it is to look at, and a clip's sound it
 * is to hear, go inline: four minutes of a clip's sound are about a megabyte, and Google takes 20 MB a request
 * inline (its audio page, read 2026-12-15), so nothing of it is left with Google past the answer. A
 * model the key may not use is passed over for the next one of its role (`models.ts`). An answer Google could not give
 * for a passing reason is asked for once more; nothing else is ever sent twice.
 */

/** How long one answer may take: hearing a clip and writing takes longer than reading words. */
const ASK_TIMEOUT_MS = { write: 150_000, review: 60_000 } as const;
/** How long a painted picture may take: a 1K picture takes Google seconds to tens of seconds. */
const PAINT_TIMEOUT_MS = 120_000;
const RETRY_AFTER_MS = 1_500;

export type GeminiDeps = { readonly fetch?: Fetch; readonly wait?: Wait };

const defaultFetch: Fetch = (input, init) => fetch(input, init);
const defaultWait: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

type InputPart =
  | { readonly type: 'text'; readonly text: string }
  | { readonly type: 'video'; readonly uri: string; readonly mime_type: 'video/mp4' }
  | { readonly type: 'image'; readonly data: string; readonly mime_type: PictureType }
  | { readonly type: 'audio'; readonly data: string; readonly mime_type: SoundType };

/** Words, a picture and a sound as Google's input names them; null for a clip, which is uploaded first. */
function inlineOf(part: EditorPart): InputPart | null {
  if (part.kind === 'text') return { type: 'text', text: part.text };
  if (part.kind === 'picture') return { type: 'image', data: Buffer.from(part.bytes).toString('base64'), mime_type: part.type };
  if (part.kind === 'sound') return { type: 'audio', data: Buffer.from(part.bytes).toString('base64'), mime_type: part.type };
  return null;
}

function bodyOf(model: string, ask: EditorAsk, input: readonly InputPart[]): string {
  return JSON.stringify({
    model,
    input,
    system_instruction: ask.instructions,
    generation_config: { thinking_level: GEMINI_THINKING[ask.role], max_output_tokens: ask.maxOutputTokens },
    response_format: { type: 'text', mime_type: 'application/json', schema: ask.schema },
    // Google keeps a stored interaction for up to 55 days: a customer's clip is never stored there by us
    store: false,
  });
}

/** One model asked once. */
async function askModel(fetcher: Fetch, key: string, model: string, ask: EditorAsk, input: readonly InputPart[]): Promise<EditorResult<EditorAnswer>> {
  const answered = await geminiJson(
    fetcher,
    key,
    { url: INTERACTIONS_URL, method: 'POST', headers: { 'content-type': 'application/json', 'api-revision': GEMINI_API_REVISION }, body: bodyOf(model, ask, input), timeoutMs: ASK_TIMEOUT_MS[ask.role] },
    interactionAnswer,
  );
  if (!answered.ok) return answered;
  const failure = interactionFailure(answered.value, key);
  if (failure) return editorFail(failure);
  const json = jsonOf(outputText(answered.value));
  return json.ok ? editorOk({ json: json.value, model: answered.value.model ?? model, usage: usageOf(answered.value) }) : json;
}

/** Whether another model of the role should be tried: only when the key may not use this one. */
const passesOver = (error: EditorError): boolean => error.kind === 'forbidden';

/** The role's models in turn, each given one more try when Google could not answer for a passing reason. */
async function askInTurn(fetcher: Fetch, wait: Wait, key: string, ask: EditorAsk, input: readonly InputPart[]): Promise<EditorResult<EditorAnswer>> {
  let last: EditorResult<EditorAnswer> = editorFail({ kind: 'forbidden', detail: 'no model of this role' });
  for (const model of GEMINI_MODELS[ask.role]) {
    last = await askModel(fetcher, key, model, ask, input);
    if (!last.ok && last.error.kind === 'unavailable') {
      await wait(RETRY_AFTER_MS);
      last = await askModel(fetcher, key, model, ask, input);
    }
    if (last.ok || !passesOver(last.error)) return last;
  }
  return last;
}

/** The painter's request: the instructions first among the words, as Google's own editing samples send them. */
function paintBodyOf(ask: PaintAsk, input: readonly InputPart[]): string {
  return JSON.stringify({
    model: GEMINI_IMAGE_MODEL,
    input: [{ type: 'text', text: ask.instructions }, ...input],
    // a JPEG: Instagram takes no other kind of cover, and every other platform takes one
    response_format: { type: 'image', mime_type: 'image/jpeg', aspect_ratio: ask.aspect, image_size: GEMINI_IMAGE_SIZE },
    store: false,
  });
}

/** One picture painted once, read by its first bytes. */
async function paintModel(fetcher: Fetch, key: string, ask: PaintAsk, input: readonly InputPart[]): Promise<EditorResult<Painted>> {
  const answered = await geminiJson(
    fetcher,
    key,
    { url: INTERACTIONS_URL, method: 'POST', headers: { 'content-type': 'application/json', 'api-revision': GEMINI_API_REVISION }, body: paintBodyOf(ask, input), timeoutMs: PAINT_TIMEOUT_MS },
    interactionAnswer,
    PAINTED_ANSWER_MAX_BYTES,
  );
  if (!answered.ok) return answered;
  const failure = interactionFailure(answered.value, key);
  if (failure) return editorFail(failure);
  const bytes = outputImage(answered.value);
  const type = bytes ? imageTypeOf(bytes) : null;
  if (!bytes || !type) return editorFail({ kind: 'malformed', detail: 'the painter answered with no picture' });
  return editorOk({ bytes, type, model: answered.value.model ?? GEMINI_IMAGE_MODEL });
}

/** Gemini as the editor's model, asked with the platform's key. */
export function geminiEditor(key: string, deps: GeminiDeps = {}): EditorModel {
  const fetcher = deps.fetch ?? defaultFetch;
  const wait = deps.wait ?? defaultWait;
  return {
    provider: 'gemini',
    hears: true,
    async paint(ask) {
      const input: InputPart[] = [];
      for (const part of ask.parts) {
        const inline = part.kind === 'text' || part.kind === 'picture' ? inlineOf(part) : null;
        // the painter is handed pictures and words: a clip and a sound are the writer's, to be heard
        if (!inline) return editorFail({ kind: 'rejected', status: 0, code: null, detail: `a ${part.kind} was put in front of the painter` });
        input.push(inline);
      }
      const painted = await paintModel(fetcher, key, ask, input);
      if (painted.ok || painted.error.kind !== 'unavailable') return painted;
      await wait(RETRY_AFTER_MS);
      return paintModel(fetcher, key, ask, input);
    },
    async ask(ask) {
      const input: InputPart[] = [];
      const heard: HeardFile[] = [];
      try {
        for (const part of ask.parts) {
          const inline = inlineOf(part);
          if (inline) {
            input.push(inline);
            continue;
          }
          if (part.kind !== 'clip') continue;
          const put = await putClip(fetcher, wait, key, part.bytes);
          if (!put.ok) return put;
          heard.push(put.value);
          input.push({ type: 'video', uri: put.value.uri, mime_type: 'video/mp4' });
        }
        return await askInTurn(fetcher, wait, key, ask, input);
      } finally {
        // heard once: the clip does not stay with Google past the answer
        for (const file of heard) await dropClip(fetcher, key, file.name);
      }
    },
  };
}
