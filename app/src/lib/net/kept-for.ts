/**
 * ── Answers kept for a time, in this isolate ─────────────────────────────────
 *
 * For a list a platform hands to everyone alike (YouTube's categories and languages, the same for every channel in a
 * language): read once, kept for `ms`, and given to every page that asks within that time. Only an answer that says it
 * was read (`ok: true`) is kept. A failure, or a read that threw, is never kept, and a read on its way is never shared:
 * a failure belongs to whoever met it (an ended sign-in is one account's, not another's), so each asker who finds
 * nothing kept reads for itself. What is kept lives in this isolate only (ISSUES §3): a cache, never a limit.
 * Framework-free.
 */

type Answer = { readonly ok: boolean };

/** Reads `key` with `read` unless an answer read within the last `ms` milliseconds is kept for it. */
export type KeptRead<T extends Answer> = (key: string, read: () => Promise<T>) => Promise<T>;

/** Answers kept by key for `ms` milliseconds after each successful read. */
export function keptFor<T extends Answer>(ms: number, now: () => number = Date.now): KeptRead<T> {
  const kept = new Map<string, { readonly answer: T; readonly until: number }>();
  return async (key, read) => {
    const held = kept.get(key);
    if (held && held.until > now()) return held.answer;
    const answer = await read();
    if (answer.ok) kept.set(key, { answer, until: now() + ms });
    return answer;
  };
}
