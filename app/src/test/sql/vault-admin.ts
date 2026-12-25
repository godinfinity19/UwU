import type { PGlite } from '@electric-sql/pglite'

/** As much of the server's client as the Vault door and reconciler use, asked of a database here. */
export function vaultAdmin(db: PGlite) {
  return {
    rpc(name: string, args: Record<string, unknown>) {
      const names = Object.keys(args)
      const values = names.map((key) => {
        const value = args[key]
        return value !== null && typeof value === 'object' && !Array.isArray(value) ? JSON.stringify(value) : value
      })
      const sql = `select public.${name}(${names.map((key, at) => `${key} => $${at + 1}`).join(', ')}) as answer`
      const answered = db.query<{ answer: unknown }>(sql, values).then(
        ({ rows }) => ({ data: rows[0]?.answer ?? null, error: null }),
        (error: Error) => ({ data: null, error: { code: '', message: error.message } }),
      )
      return Object.assign(answered, { setHeader: () => answered })
    },
    from(table: string) {
      return {
        select: (columns: string) => ({
          eq: (column: string, value: unknown) => ({
            async maybeSingle() {
              const { rows } = await db.query<Record<string, unknown>>(`select ${columns} from public.${table} where ${column} = $1`, [value])
              const row = rows[0]
              const data = row ? Object.fromEntries(Object.entries(row).map(([key, one]) => [key, one instanceof Date ? one.toISOString() : one])) : null
              return { data, error: null }
            },
          }),
        }),
      }
    },
  }
}
