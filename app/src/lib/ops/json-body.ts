import type { z } from 'zod';

/** What `schema` reads of a body, or null when it is not UTF-8, not JSON, or not exactly what the schema names. Framework-free. */
export function parseBody<T>(schema: z.ZodType<T>, body: Uint8Array): T | null {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    return null;
  }
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
