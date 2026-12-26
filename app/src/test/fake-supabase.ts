/**
 * An in-memory stand-in for the slice of the Supabase client the server code
 * uses — enough to test an action at its boundary without a database.
 *
 * Every query is RECORDED (client, table, operation, values, filters), because
 * what these tests prove is usually about the query rather than its result:
 * that a write carried `org_id`, that a refused key was never written, that a
 * read went through the person's own client. Rows live in `tables`; filters
 * select them, `order` sorts and `limit` caps them, and writes APPLY — an
 * update changes the rows its filters match, an insert adds, a delete removes —
 * so a multi-step action sees its own earlier steps. A query that asks for a
 * count (`{ count: 'exact' }`) is answered with how many rows it read or
 * wrote, and one that did not ask gets null, as postgrest-js reads a count
 * only when it asked for one: a write that decides on its count and lost the
 * option fails its tests instead of passing them.
 * `failures` makes a table (or one operation on it) answer with an error, and
 * `beforeWrite` lets a test change the world between an action's read and its
 * write — the race a conditional update exists to win; `afterRead` changes it
 * between two reads. `unique` names a
 * table's unique key, so an insert that collides with a row stored meanwhile
 * answers 23505 as Postgres does. A filter may name a path into a JSON column
 * with `->` (`progress->seq`), as PostgREST reads it.
 *
 * Auth is recorded the same way: every `auth.*` call lands in `calls` with its
 * arguments (`auth.signUp`, `auth.updateUser`, …) and answers from `auth`, or
 * with an ordinary success when a test did not say otherwise. The admin calls
 * (`auth.admin.getUserById`, `auth.admin.deleteUser`) reject an id that is not
 * a UUID, as auth-js does before it sends anything.
 *
 * Storage keeps what was uploaded in `objects`, by `bucket/path`: an upload
 * stores, a download hands the bytes back, a removal deletes, and an address is
 * signed only for an object that is there, and a listing answers one level of
 * a folder, as Storage does: a folder by its name with no id, a file with its id
 * and `created_at` (an object's `createdAt`), by name, `offset` and `limit`
 * (100 unless asked). Each call lands in `calls` (`storage.upload`, …) and
 * `failures['storage:upload']` (or `:download`, `:createSignedUrl`, `:remove`,
 * `:list`) makes that call answer with an error.
 */

export type Row = Record<string, unknown>
export type ClientKind = 'user' | 'admin'
/** `not.is` is supabase-js's `not(column, 'is', null)`: the one negation the server code uses */
const FILTER_TESTS = ['eq', 'neq', 'in', 'is', 'not.is', 'gt', 'lt', 'lte', 'ilike'] as const
export type FilterTest = (typeof FILTER_TESTS)[number]
const isFilterTest = (operator: string): operator is FilterTest => (FILTER_TESTS as readonly string[]).includes(operator)
export type Operation = 'select' | 'insert' | 'update' | 'upsert' | 'delete'

export type RecordedQuery = {
  readonly client: ClientKind
  readonly table: string
  op: Operation
  /** the columns a `select` named, as it named them; absent when the query asked for no rows back */
  columns?: string
  values?: unknown
  options?: unknown
  readonly filters: [column: string, test: FilterTest, value: unknown][]
}

/** `headers` are the ones a caller set on an `rpc` with `setHeader`, there only when it set one */
export type RecordedCall = { readonly client: ClientKind; readonly fn: string; readonly args: unknown; readonly headers?: Readonly<Record<string, string>> }

type DbAnswer = { data: unknown; error: DbError | null }
/** What `rpc` hands back: an answer awaited, and postgrest-js's `setHeader` before it is (W-230, ADR-193). */
type PendingCall = PromiseLike<DbAnswer> & { setHeader(name: string, value: string): PendingCall }

export type DbError = { code: string; message: string }

export type AuthMethod =
  | 'signInWithPassword'
  | 'signInWithOtp'
  | 'signUp'
  | 'resetPasswordForEmail'
  | 'updateUser'
  | 'signInWithOAuth'
  | 'signInWithIdToken'
  | 'admin.getUserById'
  | 'admin.deleteUser'
/** `status` is the HTTP status of an `AuthApiError` (a user that is not there answers 404, `user_not_found`) */
export type AuthAnswer = { data: unknown; error: { message: string; code?: string; status?: number } | null }

/** What Supabase Auth answers when a call succeeds and nothing else is asked for. */
const AUTH_SUCCESS: Readonly<Record<AuthMethod, (args: unknown) => unknown>> = {
  signInWithPassword: () => ({ user: { id: 'u-1' }, session: { access_token: 'session' } }),
  signInWithOtp: () => ({ user: null, session: null }),
  // confirmations on: a new user with an identity, no session yet
  signUp: () => ({ user: { id: 'u-new', identities: [{ id: 'identity-1' }] }, session: null }),
  resetPasswordForEmail: () => ({}),
  updateUser: () => ({ user: { id: 'u-1' } }),
  signInWithOAuth: () => ({ provider: 'google', url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=fake' }),
  signInWithIdToken: () => ({ user: { id: 'u-1' }, session: { access_token: 'session-for-tests' } }),
  'admin.getUserById': (args) => ({ user: { id: (args as { uid: string }).uid, email: null } }),
  'admin.deleteUser': (args) => ({ user: { id: (args as { id: string }).id } }),
}

/** auth-js's own check before an admin call names a user (`validateUUID`). */
const AUTH_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
function assertAuthUuid(id: string): void {
  if (!AUTH_UUID.test(id)) throw new Error('@supabase/auth-js: Expected parameter to be UUID but is not')
}

/** postgrest-js's `count` option, which every query method takes; a query that leaves it out is answered `count: null`. */
type Counted = { count?: 'exact' | 'planned' | 'estimated' }
type UpsertOptions = Counted & { onConflict?: string; ignoreDuplicates?: boolean }

/** The chainable surface the server code calls; awaiting it settles the query. */
export type FakeQuery = PromiseLike<unknown> & {
  select(columns?: string, opts?: Counted & { head?: boolean }): FakeQuery
  insert(values: unknown, opts?: Counted): FakeQuery
  upsert(values: unknown, opts?: UpsertOptions): FakeQuery
  update(values: unknown, opts?: Counted): FakeQuery
  delete(opts?: Counted): FakeQuery
  eq(column: string, value: unknown): FakeQuery
  neq(column: string, value: unknown): FakeQuery
  in(column: string, values: unknown): FakeQuery
  is(column: string, value: null): FakeQuery
  /** only `not(column, 'is', null)`; any other negation fails loudly instead of matching nothing */
  not(column: string, operator: string, value: unknown): FakeQuery
  gt(column: string, value: unknown): FakeQuery
  /** compared as text, which orders ISO instants written the same way (`toISOString`) */
  lt(column: string, value: unknown): FakeQuery
  /** compared as text, which orders ISO instants written the same way (`toISOString`) */
  lte(column: string, value: unknown): FakeQuery
  ilike(column: string, pattern: string): FakeQuery
  /** supabase-js's `filter(column, operator, value)`, for the operators this fake models */
  filter(column: string, operator: string, value: unknown): FakeQuery
  order(column: string, opts?: { ascending?: boolean; nullsFirst?: boolean }): FakeQuery
  limit(count: number): FakeQuery
  /** postgrest-js's; nothing here takes long enough to be cancelled */
  abortSignal(signal: AbortSignal): FakeQuery
  maybeSingle(): Promise<{ data: Row | null; error: DbError | null }>
}

export type StoredObject = { readonly bytes: Uint8Array; readonly contentType: string; readonly createdAt?: string }

export type FakeDatabase = {
  tables: Record<string, Row[]>
  /** what Supabase Storage holds, by `bucket/path` */
  objects: Record<string, StoredObject>
  /** `table` or `table:operation` → every such query answers with this error (an unmigrated table, a constraint) */
  failures: Record<string, DbError>
  /** `rpc` handlers by function name */
  functions: Record<string, (args: Record<string, unknown>) => { data: unknown; error: DbError | null }>
  /** runs just before a write applies — a test changes the world between an action's read and its write */
  beforeWrite?: (query: RecordedQuery) => void
  /** runs once a read has its rows — a test changes the world between an action's two reads */
  afterRead?: (query: RecordedQuery) => void
  /** `table` → the columns of its unique key: an insert that collides with a stored row answers 23505 */
  unique?: Record<string, readonly string[]>
  /** the most rows one read answers with, as PostgREST's `max_rows` caps every read (Supabase sets 1000); unset = no cap */
  maxRows?: number
  queries: RecordedQuery[]
  calls: RecordedCall[]
  user: { id: string } | null
  /** how Supabase Auth answers each method; unset = success */
  auth: Partial<Record<AuthMethod, AuthAnswer>>
}

export function fakeDatabase(): FakeDatabase {
  return { tables: {}, objects: {}, failures: {}, functions: {}, queries: [], calls: [], user: { id: 'u-1' }, auth: {} }
}

const NO_OBJECT: DbError = { code: '404', message: 'Object not found' }

/** Storage's default page of a listing. */
const LIST_PAGE = 100

/** One bucket of `db.objects`, as `storage.from(bucket)` answers: the five calls the server code makes. */
function fakeBucket(db: FakeDatabase, client: ClientKind, bucket: string) {
  const key = (path: string): string => `${bucket}/${path}`
  /** the call recorded, and the error a test asked this kind of call to answer with */
  const refusal = (fn: string, args: Record<string, unknown>): DbError | null => {
    db.calls.push({ client, fn: `storage.${fn}`, args: { bucket, ...args } })
    return db.failures[`storage:${fn}`] ?? null
  }
  return {
    upload: async (path: string, bytes: Uint8Array, options?: { contentType?: string; upsert?: boolean; headers?: Record<string, string> }) => {
      const error = refusal('upload', { path, contentType: options?.contentType, ...(options?.headers ? { headers: options.headers } : {}) })
      if (error) return { data: null, error }
      db.objects[key(path)] = { bytes: bytes.slice(), contentType: options?.contentType ?? 'application/octet-stream' }
      return { data: { path }, error: null }
    },
    download: async (path: string) => {
      const refused = refusal('download', { path })
      const kept = db.objects[key(path)]
      if (refused || !kept) return { data: null, error: refused ?? NO_OBJECT }
      return { data: { arrayBuffer: async () => kept.bytes.slice().buffer }, error: null }
    },
    createSignedUrl: async (path: string, seconds: number) => {
      const refused = refusal('createSignedUrl', { path, seconds })
      if (refused || !db.objects[key(path)]) return { data: null, error: refused ?? NO_OBJECT }
      return { data: { signedUrl: `https://storage.test/${key(path)}?signed=${seconds}` }, error: null }
    },
    remove: async (paths: string[]) => {
      const error = refusal('remove', { paths })
      if (error) return { data: null, error }
      for (const path of paths) delete db.objects[key(path)]
      return { data: paths.map((name) => ({ name })), error: null }
    },
    list: async (folder = '', options?: { limit?: number; offset?: number }) => {
      const error = refusal('list', { folder, ...options })
      if (error) return { data: null, error }
      const under = `${bucket}/${folder ? `${folder}/` : ''}`
      const entries = new Map<string, { name: string; id: string | null; created_at: string | null }>()
      for (const [stored, object] of Object.entries(db.objects)) {
        if (!stored.startsWith(under)) continue
        const rest = stored.slice(under.length)
        const [first = '', ...deeper] = rest.split('/')
        entries.set(first, deeper.length > 0 ? { name: first, id: null, created_at: null } : { name: first, id: `object-${stored}`, created_at: object.createdAt ?? null })
      }
      const offset = options?.offset ?? 0
      const page = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name)).slice(offset, offset + (options?.limit ?? LIST_PAGE))
      return { data: page, error: null }
    },
  }
}

const REGEX_SPECIAL = /[.*+?^${}()|[\]\\]/g

/** SQL `ILIKE` with backslash escapes, as a regular expression. */
function likePattern(pattern: string): RegExp {
  let source = ''
  for (let i = 0; i < pattern.length; i++) {
    const ch = pattern[i] ?? ''
    if (ch === '\\' && i + 1 < pattern.length) {
      i += 1
      source += (pattern[i] ?? '').replace(REGEX_SPECIAL, '\\$&')
    } else if (ch === '%') source += '.*'
    else if (ch === '_') source += '.'
    else source += ch.replace(REGEX_SPECIAL, '\\$&')
  }
  return new RegExp(`^${source}$`, 'i')
}

/** A JSON value as PostgREST's `->>` hands it over: text as it is, a number or a boolean as its text, an object as its JSON. */
function asText(value: unknown): string | null {
  if (value === null || value === undefined) return null
  return typeof value === 'string' ? value : JSON.stringify(value)
}

/**
 * A column, or a path into a JSON column read as PostgREST reads it: `progress->seq` a JSON value, and a last step
 * written `->>` (`request->>hooksOf`) that value as text. A step into a value that is not an object is null. `->>`
 * anywhere but the last step is not modelled, so it fails loudly instead of matching nothing.
 */
function cellOf(row: Row, column: string): unknown {
  const [path = '', last] = column.split('->>')
  if (column.split('->>').length > 2 || (last !== undefined && last.includes('->'))) throw new Error(`fake-supabase reads ->> as a JSON path's last step only: ${column}`)
  const [name = '', ...keys] = path.split('->')
  const value = keys.reduce<unknown>((cell, key) => (typeof cell === 'object' && cell !== null ? (cell as Row)[key] : undefined), row[name])
  if (last === undefined) return value
  return asText(typeof value === 'object' && value !== null ? (value as Row)[last] : undefined)
}

function matches(row: Row, filters: RecordedQuery['filters']): boolean {
  return filters.every(([column, test, value]) => {
    const cell = cellOf(row, column)
    switch (test) {
      case 'eq':
        return cell === value
      case 'neq':
        return cell !== value
      case 'in':
        return Array.isArray(value) && value.includes(cell)
      case 'is':
        return cell === null || cell === undefined
      case 'not.is':
        return cell !== null && cell !== undefined
      case 'gt':
        return cell !== null && cell !== undefined && String(cell) > String(value)
      case 'lt':
        return cell !== null && cell !== undefined && String(cell) < String(value)
      case 'lte':
        return cell !== null && cell !== undefined && String(cell) <= String(value)
      case 'ilike':
        return typeof cell === 'string' && likePattern(String(value)).test(cell)
    }
  })
}

function byColumn(column: string, ascending: boolean) {
  return (a: Row, b: Row): number => (String(a[column]) < String(b[column]) ? -1 : 1) * (ascending ? 1 : -1)
}

function rowsOf(values: unknown): Row[] {
  return (Array.isArray(values) ? values : [values]).filter((v): v is Row => typeof v === 'object' && v !== null)
}

type Settled = { data: Row[] | null; error: DbError | null; count: number | null }

/** A client over `db`, labelled so a test can tell the person's client from the service role. */
export function fakeClient(db: FakeDatabase, client: ClientKind) {
  const answer = async (method: AuthMethod, args: unknown): Promise<AuthAnswer> => {
    db.calls.push({ client, fn: `auth.${method}`, args })
    return db.auth[method] ?? { data: AUTH_SUCCESS[method](args), error: null }
  }
  return {
    auth: {
      getUser: async () => ({ data: { user: db.user }, error: null }),
      signInWithPassword: (args: unknown) => answer('signInWithPassword', args),
      signInWithOtp: (args: unknown) => answer('signInWithOtp', args),
      signUp: (args: unknown) => answer('signUp', args),
      resetPasswordForEmail: (email: string, options?: unknown) => answer('resetPasswordForEmail', { email, options }),
      updateUser: (args: unknown) => answer('updateUser', args),
      signInWithOAuth: (args: unknown) => answer('signInWithOAuth', args),
      signInWithIdToken: (args: unknown) => answer('signInWithIdToken', args),
      admin: {
        getUserById: async (uid: string) => {
          assertAuthUuid(uid)
          return answer('admin.getUserById', { uid })
        },
        deleteUser: async (id: string, shouldSoftDelete = false) => {
          assertAuthUuid(id)
          return answer('admin.deleteUser', { id, shouldSoftDelete })
        },
      },
    },
    storage: { from: (bucket: string) => fakeBucket(db, client, bucket) },
    rpc: (fn: string, args: Record<string, unknown>): PendingCall => {
      const call: { client: ClientKind; fn: string; args: unknown; headers?: Record<string, string> } = { client, fn, args }
      db.calls.push(call)
      const handler = db.functions[fn]
      const answer: DbAnswer = handler ? handler(args) : { data: null, error: { code: 'PGRST202', message: `no function ${fn}` } }
      const pending: PendingCall = {
        setHeader(name, value) {
          call.headers = { ...call.headers, [name]: value }
          return pending
        },
        then: (onAnswer, onFailure) => Promise.resolve(answer).then(onAnswer, onFailure),
      }
      return pending
    },
    from(table: string): FakeQuery {
      const query: RecordedQuery = { client, table, op: 'select', filters: [] }
      db.queries.push(query)
      let sort: { column: string; ascending: boolean } | null = null
      let cap: number | null = null
      let headOnly = false
      let countAsked = false
      let settled: Settled | null = null

      const rows = (): Row[] => (db.tables[table] ??= [])
      const selected = () => {
        const hit = rows().filter((row) => matches(row, query.filters))
        const sorted = sort ? [...hit].sort(byColumn(sort.column, sort.ascending)) : hit
        const most = Math.min(cap ?? Infinity, db.maxRows ?? Infinity)
        return most === Infinity ? sorted : sorted.slice(0, most)
      }
      const counted = (n: number): number | null => (countAsked ? n : null)

      const apply = (): Settled => {
        const failure = db.failures[`${table}:${query.op}`] ?? db.failures[table]
        if (failure) return { data: null, error: failure, count: null }
        if (query.op !== 'select') db.beforeWrite?.(query)

        if (query.op === 'select') {
          const hit = selected()
          db.afterRead?.(query)
          return { data: headOnly ? null : hit, error: null, count: counted(hit.length) }
        }
        if (query.op === 'insert') {
          const added = rowsOf(query.values).map((r) => ({ ...r }))
          const key = db.unique?.[table]
          if (key && added.some((row) => rows().some((stored) => key.every((k) => stored[k] === row[k])))) {
            return { data: null, error: { code: '23505', message: `duplicate key value violates the unique key of ${table}` }, count: null }
          }
          rows().push(...added)
          return { data: added, error: null, count: counted(added.length) }
        }
        if (query.op === 'upsert') {
          const opts = (query.options ?? {}) as UpsertOptions
          const keys = (opts.onConflict ?? 'id').split(',').map((k) => k.trim())
          let written = 0
          for (const value of rowsOf(query.values)) {
            const existing = rows().find((row) => keys.every((k) => row[k] === value[k]))
            // ON CONFLICT DO NOTHING: a duplicate is neither written nor counted
            if (existing && opts.ignoreDuplicates) continue
            if (existing) Object.assign(existing, value)
            else rows().push({ ...value })
            written += 1
          }
          return { data: null, error: null, count: counted(written) }
        }
        const hit = selected()
        if (query.op === 'update') for (const row of hit) Object.assign(row, query.values as Row)
        else db.tables[table] = rows().filter((row) => !hit.includes(row))
        return { data: hit, error: null, count: counted(hit.length) }
      }
      /** A query applies once; every way of awaiting it reads the same outcome. */
      const settle = (): Settled => (settled ??= apply())

      const write = (op: Operation, values?: unknown, options?: Counted): FakeQuery => {
        query.op = op
        query.values = values
        query.options = options
        countAsked ||= Boolean(options?.count)
        return builder
      }
      const filter = (column: string, test: FilterTest, value: unknown): FakeQuery => {
        query.filters.push([column, test, value])
        return builder
      }
      const builder: FakeQuery = {
        select: (columns, opts) => {
          if (columns !== undefined) query.columns = columns
          headOnly = opts?.head === true
          countAsked ||= Boolean(opts?.count)
          return builder
        },
        insert: (values, opts) => write('insert', values, opts),
        upsert: (values, opts) => write('upsert', values, opts),
        update: (values, opts) => write('update', values, opts),
        delete: (opts) => write('delete', undefined, opts),
        eq: (column, value) => filter(column, 'eq', value),
        neq: (column, value) => filter(column, 'neq', value),
        in: (column, values) => filter(column, 'in', values),
        is: (column, value) => filter(column, 'is', value),
        not: (column, operator, value) => {
          if (operator !== 'is' || value !== null) throw new Error(`fake-supabase models not(column, 'is', null) only, not ${operator}`)
          return filter(column, 'not.is', null)
        },
        gt: (column, value) => filter(column, 'gt', value),
        lt: (column, value) => filter(column, 'lt', value),
        lte: (column, value) => filter(column, 'lte', value),
        ilike: (column, pattern) => filter(column, 'ilike', pattern),
        filter: (column, operator, value) => {
          if (!isFilterTest(operator)) throw new Error(`fake-supabase does not model the operator ${operator}`)
          return filter(column, operator, value)
        },
        order: (column, opts) => {
          sort = { column, ascending: opts?.ascending ?? true }
          return builder
        },
        limit: (count) => {
          cap = count
          return builder
        },
        abortSignal: () => builder,
        maybeSingle: async () => {
          const { data, error } = settle()
          return { data: data?.[0] ?? null, error }
        },
        then: (onFulfilled, onRejected) => Promise.resolve(settle()).then(onFulfilled, onRejected),
      }
      return builder
    },
  }
}

/** The queries one client made, for asserting on writes. */
export function queriesBy(db: FakeDatabase, client: ClientKind): RecordedQuery[] {
  return db.queries.filter((q) => q.client === client)
}

/** The calls made to one Supabase Auth method, in order. */
export function authCalls(db: FakeDatabase, method: AuthMethod): RecordedCall[] {
  return db.calls.filter((call) => call.fn === `auth.${method}`)
}
