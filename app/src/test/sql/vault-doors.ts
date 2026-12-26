import type { PGlite } from '@electric-sql/pglite'

import type { VaultDoors } from '@/lib/vault-functions/door-store'

/** The two doors of 0055 asked of a database here, as `supabase-doors.ts` asks them of the project's. */
export function databaseDoors(db: PGlite): VaultDoors {
  return {
    async view({ org, consumer, requestId }) {
      const { rows } = await db.query<{ seen: unknown }>('select public.vault_view($1, $2, $3) as seen', [org, consumer, requestId])
      return rows[0]?.seen ?? null
    },
    async write({ org, consumer }, revision, call) {
      const { rows } = await db.query<{ said: unknown }>('select public.vault_write($1, $2, $3, $4::jsonb) as said', [org, consumer, revision, JSON.stringify(call)])
      return rows[0]?.said ?? null
    },
  }
}
