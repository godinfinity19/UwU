/**
 * ── The door of our own database ──
 *
 * Our gateway refuses what does not carry its key, so every request to our own database carries it, and it must not
 * travel further: a `fetch` forwards a header of ours to wherever a redirect points, so a request that carries the key
 * follows none. Framework-free.
 */

export const DOOR_HEADER = 'x-uwu-door'

/** A database as one phase reaches it. `doorKey` is our own gateway's; Supabase's address is never given one. */
export type DatabaseHome = {
  readonly url: string
  readonly anonKey: string
  /** Null where a build has none (a local or CI build): only privileged work needs it. */
  readonly serviceKey: string | null
  readonly doorKey?: string
}

export function doorHeaders({ doorKey }: Pick<DatabaseHome, 'doorKey'>): Record<string, string> {
  return doorKey ? { [DOOR_HEADER]: doorKey } : {}
}

/** `fetcher`, following no redirect for a request that carries the door key. */
export function keptOnItsHost(fetcher: typeof fetch): typeof fetch {
  return (input, init) => {
    if (!new Headers(init?.headers).has(DOOR_HEADER)) return fetcher(input, init)
    return fetcher(input, { ...init, redirect: 'manual' })
  }
}
