/**
 * An in-memory stand-in for the slice of the Supabase client the server code
 * uses — enough to test an action at its boundary without a database.
 *
 * Every query is RECORDED (client, table, operation, values, filters), because
 * what these tests prove is usually about the query rather than its result:
 * that a write carried `org_id`, that a refused key was never written, that a
 * read went through the person's own client. Rows live in `tables`; filters
 * select them, `order` sorts and `limit` caps them, and writes APPLY — an
 * update changes the rows its filters match and reports how many, an insert
 * adds, a delete removes — so a multi-step action sees its own earlier steps.
 * `failures` makes a table (or one operation on it) answer with an error, and
 * `beforeWrite` lets a test change the world between an action's read and its
 * write — the race a conditional update exists to win.
 *
 * Auth is recorded the same way: every `auth.*` call lands in `calls` with its
 * arguments (`auth.signUp`, `auth.updateUser`, …) and answers from `auth`, or
 * with an ordinary success when a test did not say otherwise.
 */

export type Row = Record<string, unknown>
export type ClientKind = 'user' | 'admin'
export type FilterTest = 'eq' | 'neq' | 'in' | 'is' | 'gt' | 'ilike'
export type Operation = 'select' | 'insert' | 'update' | 'upsert' | 'delete'

export type RecordedQuery = {
  readonly client: ClientKind
  readonly table: string
  op: Operation
  values?: unknown
  options?: unknown
  readonly filters: [column: string, test: FilterTest, value: unknown][]
}

export type RecordedCall = { readonly client: ClientKind; readonly fn: string; readonly args: unknown }

type DbError = { code: string; message: string }

export type AuthMethod =
  | 'signInWithPassword'
  | 'signInWithOtp'
  | 'signUp'
  | 'resetPasswordForEmail'
  | 'updateUser'
  | 'signInWithOAuth'
export type AuthAnswer = { data: unknown; error: { message: string; code?: string } | null }

/** What Supabase Auth answers when a call succeeds and nothing else is asked for. */
const AUTH_SUCCESS: Readonly<Record<AuthMethod, () => unknown>> = {
  signInWithPassword: () => ({ user: { id: 'u-1' }, session: { access_token: 'session' } }),
  signInWithOtp: () => ({ user: null, session: null }),
  // confirmations on: a new user with an identity, no session yet
  signUp: () => ({ user: { id: 'u-new', identities: [{ id: 'identity-1' }] }, session: null }),
  resetPasswordForEmail: () => ({}),
  updateUser: () => ({ user: { id: 'u-1' } }),
  signInWithOAuth: () => ({ provider: 'google', url: 'https://accounts.google.com/o/oauth2/v2/auth?client_id=fake' }),
}

/** The chainable surface the server code calls; awaiting it settles the query. */
export type FakeQuery = PromiseLike<unknown> & {
  select(columns?: string, opts?: { count?: 'exact'; head?: boolean }): FakeQuery
  insert(values: unknown): FakeQuery
  upsert(values: unknown, opts?: { onConflict?: string; ignoreDuplicates?: boolean }): FakeQuery
  update(values: unknown, opts?: unknown): FakeQuery
  delete(opts?: unknown): FakeQuery
  eq(column: string, value: unknown): FakeQuery
  neq(column: string, value: unknown): FakeQuery
  in(column: string, values: unknown): FakeQuery
  is(column: string, value: null): FakeQuery
  gt(column: string, value: unknown): FakeQuery
  ilike(column: string, pattern: string): FakeQuery
  order(column: string, opts?: { ascending?: boolean; nullsFirst?: boolean }): FakeQuery
  limit(count: number): FakeQuery
  maybeSingle(): Promise<{ data: Row | null; error: DbError | null }>
}

export type FakeDatabase = {
  tables: Record<string, Row[]>
  /** `table` or `table:operation` → every such query answers with this error (an unmigrated table, a constraint) */
  failures: Record<string, DbError>
  /** `rpc` handlers by function name */
  functions: Record<string, (args: Record<string, unknown>) => { data: unknown; error: DbError | null }>
  /** runs just before a write applies — a test changes the world between an action's read and its write */
  beforeWrite?: (query: RecordedQuery) => void
  queries: RecordedQuery[]
  calls: RecordedCall[]
  user: { id: string } | null
  /** how Supabase Auth answers each method; unset = success */
  auth: Partial<Record<AuthMethod, AuthAnswer>>
}

export function fakeDatabase(): FakeDatabase {
  return { tables: {}, failures: {}, functions: {}, queries: [], calls: [], user: { id: 'u-1' }, auth: {} }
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

function matches(row: Row, filters: RecordedQuery['filters']): boolean {
  return filters.every(([column, test, value]) => {
    const cell = row[column]
    switch (test) {
      case 'eq':
        return cell === value
      case 'neq':
        return cell !== value
      case 'in':
        return Array.isArray(value) && value.includes(cell)
      case 'is':
        return cell === null || cell === undefined
      case 'gt':
        return cell !== null && cell !== undefined && String(cell) > String(value)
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
    return db.auth[method] ?? { data: AUTH_SUCCESS[method](), error: null }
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
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      db.calls.push({ client, fn, args })
      const handler = db.functions[fn]
      return handler ? handler(args) : { data: null, error: { code: 'PGRST202', message: `no function ${fn}` } }
    },
    from(table: string): FakeQuery {
      const query: RecordedQuery = { client, table, op: 'select', filters: [] }
      db.queries.push(query)
      let sort: { column: string; ascending: boolean } | null = null
      let cap: number | null = null
      let headOnly = false
      let settled: Settled | null = null

      const rows = (): Row[] => (db.tables[table] ??= [])
      const selected = () => {
        const hit = rows().filter((row) => matches(row, query.filters))
        const sorted = sort ? [...hit].sort(byColumn(sort.column, sort.ascending)) : hit
        return cap === null ? sorted : sorted.slice(0, cap)
      }

      const apply = (): Settled => {
        const failure = db.failures[`${table}:${query.op}`] ?? db.failures[table]
        if (failure) return { data: null, error: failure, count: null }
        if (query.op !== 'select') db.beforeWrite?.(query)

        if (query.op === 'select') {
          const hit = selected()
          return { data: headOnly ? null : hit, error: null, count: hit.length }
        }
        if (query.op === 'insert') {
          const added = rowsOf(query.values).map((r) => ({ ...r }))
          rows().push(...added)
          return { data: added, error: null, count: null }
        }
        if (query.op === 'upsert') {
          const opts = (query.options ?? {}) as { onConflict?: string; ignoreDuplicates?: boolean }
          const keys = (opts.onConflict ?? 'id').split(',').map((k) => k.trim())
          for (const value of rowsOf(query.values)) {
            const existing = rows().find((row) => keys.every((k) => row[k] === value[k]))
            if (!existing) rows().push({ ...value })
            else if (!opts.ignoreDuplicates) Object.assign(existing, value)
          }
          return { data: null, error: null, count: null }
        }
        const hit = selected()
        if (query.op === 'update') for (const row of hit) Object.assign(row, query.values as Row)
        else db.tables[table] = rows().filter((row) => !hit.includes(row))
        return { data: hit, error: null, count: hit.length }
      }
      /** A query applies once; every way of awaiting it reads the same outcome. */
      const settle = (): Settled => (settled ??= apply())

      const write = (op: Operation, values?: unknown, options?: unknown): FakeQuery => {
        query.op = op
        query.values = values
        query.options = options
        return builder
      }
      const filter = (column: string, test: FilterTest, value: unknown): FakeQuery => {
        query.filters.push([column, test, value])
        return builder
      }
      const builder: FakeQuery = {
        select: (_columns, opts) => {
          headOnly = opts?.head === true
          return builder
        },
        insert: (values) => write('insert', values),
        upsert: (values, opts) => write('upsert', values, opts),
        update: (values) => write('update', values),
        delete: () => write('delete'),
        eq: (column, value) => filter(column, 'eq', value),
        neq: (column, value) => filter(column, 'neq', value),
        in: (column, values) => filter(column, 'in', values),
        is: (column, value) => filter(column, 'is', value),
        gt: (column, value) => filter(column, 'gt', value),
        ilike: (column, pattern) => filter(column, 'ilike', pattern),
        order: (column, opts) => {
          sort = { column, ascending: opts?.ascending ?? true }
          return builder
        },
        limit: (count) => {
          cap = count
          return builder
        },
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
