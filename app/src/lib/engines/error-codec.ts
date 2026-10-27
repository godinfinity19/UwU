import { z } from 'zod';

import type { StoredEngineError } from '@/lib/engines/errors';
import type { EngineError } from '@/lib/engines/port';
import { URL_REFUSALS } from '@/lib/net/url-refusal';

/**
 * Reading a stored engine error back: the schema of the port's error union,
 * used by the workspace loader (`lib/workspace/map.ts`) and the workspace's
 * product schema. Kept apart from the wording (`errors.ts`) so zod stays on
 * the server side of the page.
 */

const text = z.string();

const engineErrorVariants = [
  z.object({ kind: z.literal('unreachable'), detail: text }),
  z.object({ kind: z.literal('refused'), reason: z.enum(URL_REFUSALS) }),
  z.object({ kind: z.literal('unauthorized') }),
  z.object({ kind: z.literal('forbidden'), detail: text }),
  z.object({ kind: z.literal('rejected'), status: z.number().int(), detail: text }),
  z.object({ kind: z.literal('malformed'), detail: text }),
  z.object({ kind: z.literal('unsupported'), feature: text }),
  z.object({ kind: z.literal('elsewhere'), zones: z.array(text).readonly() }),
] as const;

const engineErrorSchema = z.discriminatedUnion('kind', [...engineErrorVariants]) satisfies z.ZodType<EngineError>;

/** A stored error as the workspace carries it — every kind an adapter returns, or an old row's text. */
export const storedEngineErrorSchema = z.discriminatedUnion('kind', [
  ...engineErrorVariants,
  z.object({ kind: z.literal('text'), text }),
]) satisfies z.ZodType<StoredEngineError>;

/** A stored `last_error`, read back. Anything that is not an encoded error is its own text. */
export function decodeEngineError(stored: string): StoredEngineError {
  let value: unknown;
  try {
    value = JSON.parse(stored);
  } catch {
    return { kind: 'text', text: stored };
  }
  const parsed = engineErrorSchema.safeParse(value);
  return parsed.success ? parsed.data : { kind: 'text', text: stored };
}
