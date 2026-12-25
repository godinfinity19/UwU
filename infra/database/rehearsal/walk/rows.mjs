// What one act writes in the sign-in service's tables: the rows added, and of the changed ones, which columns.
import { psql } from '../lib/stacks.mjs'

const SUPER = { user: 'supabase_admin' }

export function authRows(stack) {
  const names = psql(stack, "select tablename from pg_tables where schemaname = 'auth' and tablename <> 'schema_migrations' order by 1", SUPER).split('\n')
  return Object.fromEntries(
    names.map((name) => {
      const said = psql(stack, `select coalesce(json_agg(t), '[]') from auth.${name} t`, SUPER)
      return [name, new Map(JSON.parse(said).map((row, i) => [String(row.id ?? row.session_id ?? i), row]))]
    }),
  )
}

export function writtenBetween(before, after) {
  return Object.entries(after).flatMap(([name, rows]) => {
    const old = before[name]
    const added = [...rows.keys()].filter((id) => !old.has(id)).length
    const gone = [...old.keys()].filter((id) => !rows.has(id)).length
    const columns = new Set()
    for (const [id, row] of rows) {
      if (!old.has(id)) continue
      for (const key of Object.keys(row)) if (JSON.stringify(row[key]) !== JSON.stringify(old.get(id)[key])) columns.add(key)
    }
    if (!added && !gone && !columns.size) return []
    return [`auth.${name}: ${added} added, ${gone} gone${columns.size ? `, changed ${[...columns].join(', ')}` : ''}`]
  })
}

/** The tables `switch.sh back` names when it refuses. */
export const namedBy = (said) => [...new Set([...said.matchAll(/^ {2}(?:here|there) rows (\S+)|^ {2}(?:here|there) (\S+) \d+ rows/gm)].map((m) => m[1] ?? m[2]))]
