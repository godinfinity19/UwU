/**
 * An in-memory stand-in for the slice of the Supabase query builder the server
 * code uses — enough to test an action at its boundary without a database.
 *
 * Every query is RECORDED (client, table, operation, values, filters), because
 * what these tests prove is usually about the query rather than its result:
 * that a write carried `org_id`, that a refused key was never written, that a
 * read went through the person's own client. Rows live in `tables`; `eq` and
 * `in` filter them, `order` sorts them, and writes report how many rows their
 * filters matched — the `count` the actions check — without changing anything,
 * so one test's setup is never another's state.
 */

export type Row = Record<string, unknown>
export type ClientKind = 'user' | 'admin'
export type FilterTest = 'eq' | 'neq' | 'in'
export type Operation = 'select' | 'insert' | 'update' | 'upsert' | 'delete'

export type RecordedQuery = {
  readonly client: ClientKind
  readonly table: string
  op: Operation
  values?: unknown
  readonly filters: [column: string, test: FilterTest, value: unknown][]
}

/** The chainable surface the server code calls; awaiting it settles the query. */
export type FakeQuery = PromiseLike<unknown> & {
  select(columns?: string, opts?: { count?: 'exact'; head?: boolean }): FakeQuery
  insert(values: unknown): FakeQuery
  upsert(values: unknown, opts?: unknown): FakeQuery
  update(values: unknown, opts?: unknown): FakeQuery
  delete(opts?: unknown): FakeQuery
  eq(column: string, value: unknown): FakeQuery
  neq(column: string, value: unknown): FakeQuery
  in(column: string, values: unknown): FakeQuery
  order(column: string, opts?: { ascending?: boolean; nullsFirst?: boolean }): FakeQuery
  limit(count: number): FakeQuery
  maybeSingle(): Promise<{ data: Row | null; error: null }>
}

export type FakeDatabase = {
  tables: Record<string, Row[]>
  /** a table named here answers every query with this error — an unmigrated table, an outage */
  failures: Record<string, { code: string; message: string }>
  queries: RecordedQuery[]
  user: { id: string } | null
}

export function fakeDatabase(): FakeDatabase {
  return { tables: {}, failures: {}, queries: [], user: { id: 'u-1' } }
}

function matches(row: Row, filters: RecordedQuery['filters']): boolean {
  return filters.every(([column, test, value]) => {
    if (test === 'eq') return row[column] === value
    if (test === 'neq') return row[column] !== value
    return Array.isArray(value) && value.includes(row[column])
  })
}

/** A client over `db`, labelled so a test can tell the person's client from the service role. */
export function fakeClient(db: FakeDatabase, client: ClientKind) {
  return {
    auth: { getUser: async () => ({ data: { user: db.user }, error: null }) },
    from(table: string): FakeQuery {
      const query: RecordedQuery = { client, table, op: 'select', filters: [] }
      db.queries.push(query)
      let sort: { column: string; ascending: boolean } | null = null
      let cap: number | null = null
      let headOnly = false

      const selected = () => {
        const rows = (db.tables[table] ?? []).filter((row) => matches(row, query.filters))
        const sorted = sort ? [...rows].sort(byColumn(sort.column, sort.ascending)) : rows
        return cap === null ? sorted : sorted.slice(0, cap)
      }
      const settle = () => {
        const failure = db.failures[table]
        if (failure) return { data: null, error: failure, count: null }
        if (query.op === 'select') {
          const rows = selected()
          return { data: headOnly ? null : rows, error: null, count: rows.length }
        }
        if (query.op === 'insert' || query.op === 'upsert') return { error: null, count: null }
        return { error: null, count: selected().length }
      }

      const write = (op: Operation, values?: unknown): FakeQuery => {
        query.op = op
        query.values = values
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
        insert: (values: unknown) => write('insert', values),
        upsert: (values: unknown) => write('upsert', values),
        update: (values: unknown) => write('update', values),
        delete: () => write('delete'),
        eq: (column: string, value: unknown) => filter(column, 'eq', value),
        neq: (column: string, value: unknown) => filter(column, 'neq', value),
        in: (column: string, values: unknown) => filter(column, 'in', values),
        order: (column, opts) => {
          sort = { column, ascending: opts?.ascending ?? true }
          return builder
        },
        limit: (count) => {
          cap = count
          return builder
        },
        maybeSingle: async () => ({ data: selected()[0] ?? null, error: null }),
        then: (onFulfilled, onRejected) => Promise.resolve(settle()).then(onFulfilled, onRejected),
      }
      return builder
    },
  }
}

function byColumn(column: string, ascending: boolean) {
  return (a: Row, b: Row): number => (String(a[column]) < String(b[column]) ? -1 : 1) * (ascending ? 1 : -1)
}

/** The queries one client made, for asserting on writes. */
export function queriesBy(db: FakeDatabase, client: ClientKind): RecordedQuery[] {
  return db.queries.filter((q) => q.client === client)
}
