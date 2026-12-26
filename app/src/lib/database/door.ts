import { isDesignPreviewEnabled } from '@/lib/env'

/**
 * ── The door every request to a database leaves by ──
 *
 * Our gateway refuses what does not carry its key, so every request to our own database carries it, and it must not
 * travel further: a `fetch` forwards a header of ours to wherever a redirect points, so a request that carries the key
 * follows none.
 *
 * Nothing leaves a design preview. The Deploy looks at the bundle it ships, which holds an address people use: a form
 * pressed there asked production's own sign-in for an account and a new password (`BUG-98`), and a sign-in page, sent
 * past the place that rule stood in, asked the old project what it takes at every look (`BUG-124`). So the rule stands
 * here, where every sender passes.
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

/** What a design preview is answered: a no that no library asks again after. */
const PREVIEW_REFUSAL = { code: 'preview', message: 'a design preview has no database behind it' } as const

/** `fetcher` as a database is asked: refused in a design preview, and following no redirect while it carries the key. */
export function databaseFetch(fetcher: typeof fetch): typeof fetch {
  return async (input, init) => {
    if (isDesignPreviewEnabled()) return Response.json(PREVIEW_REFUSAL, { status: 403 })
    if (!new Headers(init?.headers).has(DOOR_HEADER)) return fetcher(input, init)
    return fetcher(input, { ...init, redirect: 'manual' })
  }
}
