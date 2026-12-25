import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { toBase64Url } from '@/lib/crypto/base64url'
import { toHex } from '@/lib/crypto/hex'
import type { EngineResult } from '@/lib/engines/port'
import { AGENT_WIRE } from '@/lib/ops/agent-ask'
import { signedBytes } from '@/lib/ops/signature'

import { asServiceRole, createUser, freshDatabase } from './harness'
import { issueRelease } from './ops-release'

/**
 * A release and its customer's work through the whole of the product's side (ADR-227, 0054): a host's signed ask at the
 * agent's door, the door's own clock, and the journal's real functions and grants behind it. Only the engine is a
 * stand-in, which says that a run is under way, or nothing at all, for as long as the test says so.
 */

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const IDLE: EngineResult<boolean> = { ok: true, value: true }
const BUSY: EngineResult<boolean> = { ok: true, value: false }
const SILENT: EngineResult<boolean> = { ok: false, error: { kind: 'unreachable', detail: 'timeout' } }
const LATER = { v: 1, answer: 'later' }

const state = vi.hoisted(() => ({ db: null as unknown as PGlite, says: null as unknown as EngineResult<boolean> }))
vi.mock('@/lib/supabase/admin', () => ({ createSupabaseAdminClient: () => serverClient(state.db) }))
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: () => undefined }))
vi.mock('@/lib/crypto/encryption', () => ({ decryptSecret: (sealed: string) => sealed }))
vi.mock('@/lib/net/safe-url', () => ({ assertPublicHttpUrl: async () => ({ ok: true }) }))
vi.mock('@/lib/engines', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/engines')>()),
  engineFor: () => ({ isIdle: async () => state.says }),
}))

const { answerAgentAsk } = await import('@/lib/ops/agent-door')

type Row = Record<string, unknown>
type Ask = (sql: string, values: readonly unknown[]) => Promise<Row[]>

/** The server's client over a real Postgres: a call by its arguments' names, a read by its filters, and rows in JSON, as PostgREST gives them. */
function serverClient(db: PGlite) {
  const ask: Ask = async (sql, values) => {
    const asked = () => db.query<{ row: Row }>(`select to_jsonb(r) as row from (${sql}) r`, [...values])
    return (await asServiceRole(db, asked)).rows.map(({ row }) => row)
  }
  return {
    rpc: (fn: string, args: Row) => ({
      setHeader: async () => {
        const named = Object.keys(args).map((name, i) => `${name} => $${i + 1}`)
        const rows = await ask(`select * from public.${fn}(${named})`, Object.values(args))
        const [first] = rows
        return { data: first && fn in first ? first[fn] : rows, error: null }
      },
    }),
    from: (table: string) => ({ select: (columns: string) => reading(ask, `select ${columns} from public.${table}`) }),
  }
}

function reading(ask: Ask, select: string) {
  const values: unknown[] = []
  const filters: string[] = []
  let tail = ''
  const against = (value: unknown): string => `$${values.push(value)}`
  const only = (filter: string) => {
    filters.push(filter)
    return query
  }
  const ending = (part: string) => {
    tail += part
    return query
  }
  const rows = () => ask(`${select} where ${filters.join(' and ')}${tail}`, values)
  const query = {
    eq: (column: string, value: unknown) => only(`${column} = ${against(value)}`),
    gt: (column: string, value: unknown) => only(`${column} > ${against(value)}`),
    in: (column: string, value: readonly unknown[]) => only(`${column} = any(${against(value)})`),
    is: (column: string, value: null) => only(`${column} is ${value}`),
    not: (column: string, operator: 'is', value: null) => only(`${column} ${operator} not ${value}`),
    order: (column: string, { ascending = true } = {}) => ending(` order by ${column} ${ascending ? 'asc' : 'desc'}`),
    limit: (count: number) => ending(` limit ${count}`),
    maybeSingle: async () => ({ data: (await rows())[0] ?? null, error: null }),
    then: <T>(onAnswer: (answer: { data: Row[]; error: null }) => T, onFailure: (reason: unknown) => T): Promise<T> =>
      rows().then((data) => onAnswer({ data, error: null }), onFailure),
  }
  return query
}

let host: { readonly signing: CryptoKey; readonly raw: Uint8Array }
let server: string
let orgId: string
let connectionId: string
let asked = 0

/** What the door answers the host's ask at a moment of the door's own clock, from an address that has not asked before. */
async function newestAt(nowMs: number): Promise<{ answer: string; release?: number; generation?: number }> {
  const body = new TextEncoder().encode(JSON.stringify({ v: 1, ask: 'newest', key: toBase64Url(host.raw) }))
  const signature = await crypto.subtle.sign({ name: 'Ed25519' }, host.signing, signedBytes(AGENT_WIRE, String(nowMs), body))
  asked += 1
  const headers = {
    'content-length': String(body.byteLength),
    'cf-connecting-ip': `203.0.113.${asked}`,
    [AGENT_WIRE.timestampHeader]: String(nowMs),
    [AGENT_WIRE.signatureHeader]: toBase64Url(new Uint8Array(signature)),
  }
  const res = await answerAgentAsk(new Request('https://dashboard.example.test/api/ops/agent', { method: 'POST', headers, body }), nowMs)
  expect(res.status).toBe(200)
  return (await res.json()) as { answer: string; release?: number; generation?: number }
}

type Kept = { readonly ended: string | null; readonly kept_at: Date; readonly unheard_since: Date | null }
async function keptOf(sequence: number): Promise<Kept> {
  const kept = `select ended, kept_at, unheard_since from public.ops_releases where server_id = $1 and sequence = $2`
  const { rows } = await state.db.query<Kept>(kept, [server, sequence])
  const [row] = rows
  if (!row) throw new Error(`no release ${sequence}`)
  return row
}

beforeAll(async () => {
  state.db = await freshDatabase()
  const user = await createUser(state.db, 'waits@example.test')
  const member = await state.db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [user.id])
  orgId = member.rows[0]?.org_id ?? ''
  const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
  host = { signing: pair.privateKey, raw: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)) }
  const made = await state.db.query<{ id: string; connection_id: string }>(
    `with engine as (
       insert into public.engine_connections (org_id, engine, base_url, api_key_ciphertext)
       values ($1, 'n8n', 'https://engine.example.com', 'key') returning id)
     insert into public.managed_servers (org_id, provider, connection_id) select $1, 'contabo', id from engine returning id, connection_id`,
    [orgId],
  )
  server = made.rows[0]?.id ?? ''
  connectionId = made.rows[0]?.connection_id ?? ''
  await state.db.query(`select public.ops_adopt($1)`, [server])
  await state.db.query(`select e.* from public.ops_agent_open($1, 1, 60) o, lateral public.ops_agent_enroll($1, o.token, $2) e`, [server, toHex(host.raw)])
}, 60_000)
afterAll(async () => state.db.close())
beforeEach(() => {
  vi.stubEnv('OPS_AGENT_DOOR', '1')
  for (const level of ['info', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => undefined)
})

describe('a release of a server whose customer’s run never ends', () => {
  it('waits six hours, is put off in a word the journal keeps, and stands in no later one’s way', async () => {
    state.says = BUSY
    const first = await issueRelease(state.db, server)
    const issuedMs = (await keptOf(first)).kept_at.getTime()
    for (const waited of [0, HOUR, 3 * HOUR, 6 * HOUR - 1000]) expect(await newestAt(issuedMs + waited)).toEqual({ v: 1, answer: 'later' })
    expect(await keptOf(first)).toMatchObject({ ended: null })

    expect(await newestAt(issuedMs + 6 * HOUR + 1000)).toEqual({ v: 1, answer: 'held', generation: 1 })
    expect(await keptOf(first)).toMatchObject({ ended: 'customer_busy' })
    state.says = IDLE
    expect(await newestAt(issuedMs + 7 * HOUR)).toEqual({ v: 1, answer: 'held', generation: 1 })

    state.says = BUSY
    const second = await issueRelease(state.db, server)
    const againMs = (await keptOf(second)).kept_at.getTime()
    expect(await newestAt(againMs)).toEqual({ v: 1, answer: 'later' })
    state.says = IDLE
    expect(await newestAt(againMs + HOUR)).toMatchObject({ answer: 'release', release: second })
    expect(await keptOf(second)).toMatchObject({ ended: null })
  })

  it('waits for a start on its way to the engine, which knows nothing of it yet', async () => {
    state.says = IDLE
    const release = await issueRelease(state.db, server)
    const ticket = '00000000-0000-4000-8000-0000000000aa'
    await state.db.query(`select public.ops_start_open($1, $2, $3, 'run')`, [ticket, server, orgId])
    expect(await newestAt(Date.now())).toEqual({ v: 1, answer: 'later' })
    await state.db.query(`select public.ops_start_close($1, $2, 'settled')`, [ticket, orgId])
    expect(await newestAt(Date.now())).toMatchObject({ answer: 'release', release })
  })

  it('waits for a run of the product’s own, which the engine only keeps waiting', async () => {
    state.says = IDLE
    const release = await issueRelease(state.db, server)
    await state.db.query(
      `insert into public.workflow_runs (org_id, connection_id, engine_run_id, engine_workflow_id, status, request)
       values ($1, $2, '41', 'uwuContentRepost', 'running', '{"v": 1}')`,
      [orgId, connectionId],
    )
    expect(await newestAt(Date.now())).toEqual(LATER)
    await state.db.query(`update public.workflow_runs set status = 'succeeded', finished_at = now() where connection_id = $1`, [connectionId])
    expect(await newestAt(Date.now())).toMatchObject({ answer: 'release', release })
  })

  it('is begun over the work once its operator issued it so, and never before', async () => {
    state.says = BUSY
    await issueRelease(state.db, server)
    expect(await newestAt(Date.now())).toEqual({ v: 1, answer: 'later' })
    const release = await issueRelease(state.db, server, { overWork: true })
    expect(await newestAt(Date.now())).toMatchObject({ answer: 'release', release })
  })
})

describe('a release of a server whose engine says nothing', () => {
  it('is offered at once while no release of ours is known to have run there', async () => {
    state.says = SILENT
    const release = await issueRelease(state.db, server)
    expect(await newestAt(Date.now())).toMatchObject({ answer: 'release', release })
    expect(await keptOf(release)).toMatchObject({ unheard_since: null })
  })

  it('waits, once one has run there, until the engine has been silent for half an hour, which an answer ends', async () => {
    const ran = await issueRelease(state.db, server)
    await state.db.query(`select public.ops_release_report($1, $2, 'healthy')`, [toHex(host.raw), ran])
    const release = await issueRelease(state.db, server)
    const silentSince = async (): Promise<number> => (await keptOf(release)).unheard_since?.getTime() ?? Number.NaN

    state.says = SILENT
    expect(await newestAt(Date.now())).toEqual(LATER)
    const since = await silentSince()
    expect(await newestAt(since + 29 * MINUTE)).toEqual(LATER)
    state.says = BUSY
    expect(await newestAt(since + 29 * MINUTE)).toEqual(LATER)
    state.says = SILENT
    expect(await newestAt(since + 31 * MINUTE)).toEqual(LATER)
    expect(await newestAt((await silentSince()) + 30 * MINUTE)).toMatchObject({ answer: 'release', release })
  })
})
