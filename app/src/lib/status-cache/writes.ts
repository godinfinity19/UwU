/**
 * Which organizations a request to the database writes to, told to whoever keeps something of theirs. Every write of
 * this process leaves through one fetch (`lib/supabase/fetch.ts`), so a cache that listens here misses none, whoever
 * wrote it and whether or not a page was told. Pure: the Worker carries it and nobody listens there.
 */

export type Written = readonly string[] | 'all'
type Listener = (orgs: Written) => void

/** What a dashboard's summary is read from, and what takes it away from a reader. */
const TABLES: ReadonlySet<string> = new Set([
  'engine_connections',
  'workflow_installs',
  'workflow_runs',
  'managed_servers',
  'memberships',
  'organizations',
])

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const isId = (value: unknown): value is string => typeof value === 'string' && ID.test(value)

function orgsOfRows(body: unknown): Written {
  if (typeof body !== 'string') return 'all'
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return 'all'
  }
  const orgs = new Set<string>()
  for (const row of Array.isArray(parsed) ? parsed : [parsed]) {
    const org: unknown = typeof row === 'object' && row !== null ? Reflect.get(row, 'org_id') : null
    if (!isId(org)) return 'all'
    orgs.add(org)
  }
  return orgs.size > 0 ? [...orgs] : 'all'
}

function orgOfFunction(body: unknown): Written {
  if (typeof body !== 'string') return 'all'
  try {
    const org: unknown = Reflect.get(Object(JSON.parse(body)), 'p_org')
    return isId(org) ? [org] : 'all'
  } catch {
    return 'all'
  }
}

/** Null when the request writes nothing a summary is made of. A write that cannot say whose it is says `all`. */
export function writtenOrgs(method: string, url: URL, body: unknown): Written | null {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null
  if (url.pathname.includes('/auth/v1/admin/users') && method === 'DELETE') return 'all'
  const [, path] = url.pathname.split('/rest/v1/')
  if (path === undefined) return null
  if (path.startsWith('rpc/')) return orgOfFunction(body)
  if (!TABLES.has(path)) return null
  const filtered = url.searchParams.get('org_id')
  if (filtered !== null) {
    const org = filtered.replace(/^eq\./, '')
    return filtered.startsWith('eq.') && isId(org) ? [org] : 'all'
  }
  return method === 'POST' ? orgsOfRows(body) : 'all'
}

/* on globalThis: Next builds a module once for each of its layers, and a write in one must reach a cache in another */
const LISTENER = Symbol.for('uwu.status-cache.listener')
const shared = globalThis as { [LISTENER]?: Listener | null }

export function onDatabaseWrite(listener: Listener | null): void {
  shared[LISTENER] = listener
}

/**
 * `send`, told of before it leaves and again once it ends: a read that starts while the write is on its way keeps its
 * answer under a name nobody asks for afterwards. Told after a failure too, since the write may have happened.
 */
export async function toldOfWrite<T>(method: string, url: URL, body: unknown, send: () => Promise<T>): Promise<T> {
  const tell = () => {
    const listener = shared[LISTENER]
    const orgs = listener ? writtenOrgs(method, url, body) : null
    if (orgs) listener?.(orgs)
  }
  tell()
  try {
    return await send()
  } finally {
    tell()
  }
}
