import 'server-only';

import { z } from 'zod';

import { editorFail, editorOk, type EditorAnswer, type EditorAsk, type EditorError, type EditorModel, type EditorResult } from '../port';
import { dropClip, putClip, type HeardFile, type Wait } from './files';
import { geminiJson, interactionAnswer, interactionFailure, INTERACTIONS_URL, jsonOf, outputText, usageOf, type Fetch } from './interactions';
import { GEMINI_API_REVISION, GEMINI_KEY_CHECK_MODEL, GEMINI_MODELS, GEMINI_THINKING } from './models';

/**
 * ── Gemini in the editor's seat, with the customer's own key (ADR-137, ADR-099) ──
 *
 * The adapter and nothing else: it turns an ask of the port into Google's request and Google's answer into the
 * port's. It knows no principle, no platform and no rule of the room. When the product's own model is served, a
 * second file like this one takes the seat (`router.ts`) and this one is deleted.
 *
 * A clip the model is to hear is uploaded, heard once and deleted. A model the key may not use is passed over for
 * the next one of its role (`models.ts`). An answer Google could not give for a passing reason is asked for once
 * more; nothing else is ever sent twice.
 */

/** How long one answer may take: hearing a clip and writing takes longer than reading words. */
const ASK_TIMEOUT_MS = { write: 150_000, review: 60_000 } as const;
const CHECK_TIMEOUT_MS = 20_000;
const RETRY_AFTER_MS = 1_500;

export type GeminiDeps = { readonly fetch?: Fetch; readonly wait?: Wait };

const defaultFetch: Fetch = (input, init) => fetch(input, init);
const defaultWait: Wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

type InputPart = { readonly type: 'text'; readonly text: string } | { readonly type: 'video'; readonly uri: string; readonly mime_type: 'video/mp4' };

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

/** Gemini as the editor's model, asked with one customer's key. */
export function geminiEditor(key: string, deps: GeminiDeps = {}): EditorModel {
  const fetcher = deps.fetch ?? defaultFetch;
  const wait = deps.wait ?? defaultWait;
  return {
    provider: 'gemini',
    hears: true,
    async ask(ask) {
      const input: InputPart[] = [];
      const heard: HeardFile[] = [];
      try {
        for (const part of ask.parts) {
          if (part.kind === 'text') {
            input.push({ type: 'text', text: part.text });
            continue;
          }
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

const CHECK_ASK: EditorAsk = {
  role: 'review',
  instructions: 'Answer with the JSON object {"ok": true} and nothing else.',
  parts: [{ kind: 'text', text: 'ok?' }],
  schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] },
  maxOutputTokens: 256,
};

/**
 * Whether Google takes a key, asked with the smallest request there is: nothing of a customer's goes with it. Null
 * when the key works, or why it does not.
 */
export async function checkGeminiKey(key: string, deps: GeminiDeps = {}): Promise<EditorError | null> {
  const fetcher = deps.fetch ?? defaultFetch;
  const answered = await geminiJson(
    fetcher,
    key,
    { url: INTERACTIONS_URL, method: 'POST', headers: { 'content-type': 'application/json', 'api-revision': GEMINI_API_REVISION }, body: bodyOf(GEMINI_KEY_CHECK_MODEL, CHECK_ASK, [{ type: 'text', text: 'ok?' }]), timeoutMs: CHECK_TIMEOUT_MS },
    interactionAnswer,
  );
  if (!answered.ok) return answered.error;
  return interactionFailure(answered.value, key);
}

/** A key as Google hands one out: letters, digits, the dash, the underscore and the dot, with no space. */
export const geminiKeyShape = z
  .string()
  .trim()
  .min(20)
  .max(200)
  .regex(/^[A-Za-z0-9._-]+$/);
