import 'server-only';

import { z } from 'zod';

import { readCappedText } from '@/lib/net/capped-body';
import { oneLine } from '@/lib/text';

import { editorFail, editorOk, type EditorError, type EditorResult, type EditorUsage } from '../port';

/**
 * ── One call to the Gemini API (ADR-137) ─────────────────────────────────────
 *
 * Built from Google's own pages, read on 2026-11-25 (`docs/research/full-automation-sources.md` §1): the Interactions
 * API, which Google calls the default for new work and `generateContent` legacy. The rules every call keeps:
 *
 *  - the key travels in a header and never in an address, and no line that logs a call holds it;
 *  - `store: false` on every interaction: Google otherwise keeps a request for up to 55 days;
 *  - a time limit, and `redirect: 'manual'`, so a key is never replayed to a host a 3xx names;
 *  - an answer is read no further than its cap and parsed by a schema before anything uses it;
 *  - nothing here throws: an answer, or one of the port's reasons.
 */

export const GEMINI_HOST = 'generativelanguage.googleapis.com';
export const GEMINI_ORIGIN = `https://${GEMINI_HOST}`;
export const INTERACTIONS_URL = `${GEMINI_ORIGIN}/v1beta/interactions`;

/** The largest answer read: a clip's words and what was said in it are a few thousand characters. */
const ANSWER_MAX_BYTES = 2 * 1024 * 1024;
/** The largest painted answer read: a 1K picture is well under a megabyte as base64 (ADR-151). */
export const PAINTED_ANSWER_MAX_BYTES = 12 * 1024 * 1024;

export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

/** Google's codes for an answer its own policy stopped (`api-errors`, "Generation blocked codes"). */
const BLOCKED = new Set(['safety', 'recitation', 'language', 'prohibited_content', 'spii', 'blocklist', 'content_blocked', 'image_safety', 'image_prohibited_content', 'image_recitation', 'image_other']);

const errorBody = z.object({ error: z.object({ code: z.union([z.string(), z.number()]).optional(), message: z.string().optional(), status: z.string().optional() }) });

/** What Google said, with nothing of the key in it even if a message ever echoed one. */
function detailOf(message: string | undefined, key: string): string {
  return oneLine((message ?? 'no message').replaceAll(key, '<key>')).slice(0, 300);
}

/** Google's refusal in the port's kinds: by its own code first, by the HTTP status where it gave none we know. */
export function geminiError(status: number, text: string, key: string): EditorError {
  let code: string | null = null;
  let message: string | undefined;
  try {
    const parsed = errorBody.safeParse(JSON.parse(text));
    if (parsed.success) {
      const raw = parsed.data.error.code;
      // the Interactions API answers a word; the older surface answers the HTTP number and a word in `status`
      code = typeof raw === 'string' ? raw : (parsed.data.error.status?.toLowerCase() ?? null);
      message = parsed.data.error.message;
    }
  } catch {
    // not JSON: the status alone decides
  }
  const detail = detailOf(message, key);
  if (code && BLOCKED.has(code)) return { kind: 'blocked', code, detail };
  if (code === 'authentication' || code === 'unauthenticated' || status === 401) return { kind: 'unauthorized', detail };
  // Google answers a key it does not know with 400 and these words, not with 401
  if (status === 400 && /api key not valid|api_key_invalid/i.test(message ?? '')) return { kind: 'unauthorized', detail };
  if (code === 'payment_required' || code === 'failed_precondition' || status === 402) return { kind: 'billing', detail };
  if (code === 'permission_denied' || code === 'model_not_found' || status === 403) return { kind: 'forbidden', detail };
  if (code === 'rate_limit_exceeded' || code === 'quota_exceeded' || code === 'too_many_requests' || code === 'resource_exhausted' || status === 429) return { kind: 'limit', detail };
  if (status >= 500 || code === 'api_error' || code === 'service_unavailable' || code === 'deadline_exceeded' || code === 'unavailable') return { kind: 'unavailable', detail };
  return { kind: 'rejected', status, code, detail };
}

export type GeminiCall = {
  readonly url: string;
  readonly method: 'GET' | 'POST' | 'DELETE';
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: BodyInit;
  readonly timeoutMs: number;
};

/** One request with the key in its header, answered with the response or with why there is none. */
export async function geminiSend(fetcher: Fetch, key: string, call: GeminiCall): Promise<EditorResult<Response>> {
  try {
    const response = await fetcher(call.url, {
      method: call.method,
      headers: { 'x-goog-api-key': key, ...call.headers },
      body: call.body,
      redirect: 'manual',
      signal: AbortSignal.timeout(call.timeoutMs),
    });
    return editorOk(response);
  } catch (error) {
    // the fetch's own line may carry the address: only that it could not be reached is kept
    const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    return editorFail({ kind: 'unavailable', detail: timedOut ? 'no answer in time' : 'could not be reached' });
  }
}

/** A JSON answer read no further than its cap and parsed by `schema`; a refusal read in the port's kinds. */
export async function geminiJson<T>(fetcher: Fetch, key: string, call: GeminiCall, schema: z.ZodType<T>, cap: number = ANSWER_MAX_BYTES): Promise<EditorResult<T>> {
  const sent = await geminiSend(fetcher, key, call);
  if (!sent.ok) return sent;
  const read = await readCappedText(sent.value, cap);
  if (!read.ok) return editorFail(read.reason === 'tooLarge' ? { kind: 'malformed', detail: `the answer was larger than ${Math.round(cap / 1024 / 1024)} MB` } : { kind: 'unavailable', detail: 'the answer was cut off' });
  if (!sent.value.ok) return editorFail(geminiError(sent.value.status, read.text, key));
  let body: unknown = null;
  if (read.text.trim() !== '') {
    try {
      body = JSON.parse(read.text);
    } catch {
      return editorFail({ kind: 'malformed', detail: 'the answer was not JSON' });
    }
  }
  const parsed = schema.safeParse(body);
  return parsed.success ? editorOk(parsed.data) : editorFail({ kind: 'malformed', detail: oneLine(parsed.error.issues[0]?.message ?? 'unexpected shape') });
}

/** A block of an answer: words, or a picture as base64 with its type (`image` blocks, the image generation page). */
const contentPart = z.object({ type: z.string(), text: z.string().optional(), data: z.string().optional(), mime_type: z.string().max(60).optional() });

/** An interaction as it answers: its steps (the dated revision's shape), or `outputs` as one of Google's own samples still reads it. */
export const interactionAnswer = z.object({
  status: z.string().optional(),
  model: z.string().optional(),
  steps: z.array(z.object({ type: z.string(), content: z.array(contentPart).max(200).optional() })).max(200).optional(),
  outputs: z.array(contentPart).max(200).optional(),
  usage: z.object({ total_input_tokens: z.number().optional(), total_output_tokens: z.number().optional(), total_thought_tokens: z.number().optional() }).optional(),
  error: z.object({ code: z.string().optional(), message: z.string().optional() }).optional(),
});
export type Interaction = z.infer<typeof interactionAnswer>;
type ContentPart = z.infer<typeof contentPart>;

/** The blocks of the model's last `model_output` step, or the older `outputs`. */
function lastOutput(interaction: Interaction): readonly ContentPart[] {
  const outputs = (interaction.steps ?? []).filter((step) => step.type === 'model_output');
  return outputs.length > 0 ? (outputs[outputs.length - 1]?.content ?? []) : (interaction.outputs ?? []);
}

/** The model's last words: the text of its last `model_output` step, joined. */
export function outputText(interaction: Interaction): string {
  return lastOutput(interaction)
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('');
}

/** The last picture the model painted, as bytes: `interaction.output_image` in Google's own clients. Null when there is none. */
export function outputImage(interaction: Interaction): Uint8Array | null {
  const picture = [...lastOutput(interaction)].reverse().find((part) => part.type === 'image' && typeof part.data === 'string' && part.data !== '');
  if (!picture?.data) return null;
  try {
    return new Uint8Array(Buffer.from(picture.data, 'base64'));
  } catch {
    return null;
  }
}

/** What an interaction cost: what went in, and what came out with the thinking Google bills as output. */
export function usageOf(interaction: Interaction): EditorUsage {
  const usage = interaction.usage ?? {};
  return { input: usage.total_input_tokens ?? 0, output: (usage.total_output_tokens ?? 0) + (usage.total_thought_tokens ?? 0) };
}

/** A model's JSON answer as an object: its text parsed, a code fence around it let go. */
export function jsonOf(text: string): EditorResult<unknown> {
  const bare = text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  if (bare === '') return editorFail({ kind: 'malformed', detail: 'the model answered with no text' });
  try {
    return editorOk(JSON.parse(bare));
  } catch {
    return editorFail({ kind: 'malformed', detail: 'the model answered with text that is not JSON' });
  }
}

/** An interaction that ended without an answer: stopped by Google's policy, or failed there. Null when it completed. */
export function interactionFailure(interaction: Interaction, key: string): EditorError | null {
  const code = interaction.error?.code ?? null;
  if (code && BLOCKED.has(code)) return { kind: 'blocked', code, detail: detailOf(interaction.error?.message, key) };
  if (interaction.error) return { kind: 'rejected', status: 200, code, detail: detailOf(interaction.error.message, key) };
  if (interaction.status && interaction.status !== 'completed') return { kind: 'unavailable', detail: `the interaction ended as ${oneLine(interaction.status).slice(0, 40)}` };
  return null;
}
