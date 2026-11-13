import 'server-only';

import { z } from 'zod';

import { decryptSecret, encryptSecret } from '@/lib/crypto/encryption';

/**
 * ── A value the browser carries and only this server reads, until it ends ───
 *
 * Meta's sign-in leaves the dashboard and comes back (ADR-107): the state that proves the answer is the one
 * we asked for, and, while a person chooses among several Pages, the user token that lists them, wait in a
 * cookie for a few minutes. Sealed with the same AES-256-GCM envelope as every stored token, with its end
 * inside it, so a cookie kept past its time, edited, or carried from another installation reads as nothing.
 */

const envelope = z.object({ value: z.unknown(), until: z.number() });

/** `value` sealed for `ttlMs`. */
export function seal(value: unknown, ttlMs: number, now: number = Date.now()): string {
  return encryptSecret(JSON.stringify({ value, until: now + ttlMs }));
}

/** What `seal` sealed, while it lasts and in the shape `schema` expects; null for anything else. */
export function unseal<T>(sealed: string | undefined, schema: z.ZodType<T>, now: number = Date.now()): T | null {
  if (!sealed) return null;
  try {
    const opened = envelope.safeParse(JSON.parse(decryptSecret(sealed)));
    if (!opened.success || opened.data.until < now) return null;
    const value = schema.safeParse(opened.data.value);
    return value.success ? value.data : null;
  } catch {
    // a cookie that is not ours, or was cut, or was sealed with a key this installation no longer holds
    return null;
  }
}
