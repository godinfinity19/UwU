import type { PGlite } from '@electric-sql/pglite'
import { randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { toBase64Url } from '@/lib/crypto/base64url'
import { editorFail, editorOk, type EditorError, type EditorModel } from '@/lib/editor/port'
import { sealPass } from '@/lib/engine-model/pass'
import { _clearRateLimits } from '@/lib/guardrails/rate-limit'
import { AGENT_WIRE } from '@/lib/ops/agent-ask'
import { signedBytes } from '@/lib/ops/signature'
import { STATUS } from '@/lib/vault-functions/answers'
import { doorStore } from '@/lib/vault-functions/door-store'
import { forgetAnswer } from '@/lib/vault-functions/forget'
import { KEPT_ANSWER_MS } from '@/lib/vault-functions/ledger'
import { MEDIA_ANALYZE } from '@/lib/vault-functions/media-analyze'
import { digestOfSecret, mintSecret } from '@/lib/vault-functions/secret'

import { createUser, freshDatabase } from './harness'
import { vaultAdmin } from './vault-admin'
import { databaseDoors } from './vault-doors'
import { issueGrant, orgOf, type GrantOf } from './vault-rows'

/**
 * `POST /api/vault/calls` over migration 0055, and the contract a runtime is written against
 * (`runtime/vault/tests/contract/door.json`): every answer there, got from the door itself.
 */

type Contract = {
  readonly path: string
  readonly call: { readonly requestId: string; readonly fn: string; readonly version: number; readonly input: unknown }
  readonly limits: { readonly bodyBytes: number; readonly callsPerMinute: number }
  readonly answers: readonly { readonly name: string; readonly status: number; readonly body: Record<string, unknown>; readonly again: string }[]
}
const CONTRACT = JSON.parse(readFileSync(fileURLToPath(new URL('../../../../runtime/vault/tests/contract/door.json', import.meta.url)), 'utf8')) as Contract
const OUTPUT = (CONTRACT.answers[0]!.body as { output: unknown }).output

const state = vi.hoisted(() => ({ db: null as unknown as PGlite, seat: null as unknown, down: false, troubles: [] as unknown[][] }))
vi.mock('@/lib/supabase/admin', () => ({
  createSupabaseAdminClient: () => {
    if (state.down) throw new Error('the database is down')
    return vaultAdmin(state.db)
  },
}))
vi.mock('@/lib/editor/router', () => ({ editorFor: async () => state.seat }))
vi.mock('@/lib/observability/server', () => ({ reportServerTrouble: (...args: unknown[]) => state.troubles.push(args) }))

const { answerVaultCall } = await import('@/lib/vault-functions/door')

let db: PGlite
let made = 0
let knocks = 0

beforeAll(async () => {
  db = await freshDatabase()
}, 60_000)
afterAll(async () => db.close())

const seatOf = (answer: () => Promise<unknown> | unknown): EditorModel => ({
  provider: 'gemini',
  hears: true,
  ask: async () => {
    const said = (await answer()) as { kind?: string }
    return said.kind ? editorFail(said as EditorError) : editorOk({ json: said, model: 'm', usage: { input: 1, output: 1 } })
  },
})

beforeEach(() => {
  _clearRateLimits()
  state.db = db
  state.down = false
  state.troubles = []
  state.seat = seatOf(() => OUTPUT)
  vi.stubEnv('VAULT_CALL_DOOR', '1')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

async function consumer(grant: GrantOf | null = {}) {
  const org = await orgOf(db, await createUser(db, `door-${(made += 1)}@example.com`))
  const id = crypto.randomUUID()
  const { secret, digest } = await mintSecret()
  await db.query(`select public.vault_consumer_issue($1, $2, 'runtime', 'standalone', $3, gen_random_uuid())`, [id, org, digest])
  const granted = grant && (await issueGrant(db, org, id, grant))
  return { org, id, secret, grant: granted, bearer: `Bearer ${id}.${secret}` }
}

type Sent = { bearer?: string | null; body?: unknown; length?: string | null; address?: string; headers?: Record<string, string>; functions?: (typeof MEDIA_ANALYZE)[] }

async function send(sent: Sent = {}): Promise<{ status: number; body: unknown }> {
  const text = typeof sent.body === 'string' ? sent.body : JSON.stringify(sent.body ?? CONTRACT.call)
  const headers = new Headers({ 'cf-connecting-ip': sent.address ?? `10.0.0.${(knocks += 1)}`, ...sent.headers })
  if (sent.bearer) headers.set('authorization', sent.bearer)
  if (sent.length !== null) headers.set('content-length', sent.length ?? String(new TextEncoder().encode(text).byteLength))
  const response = await answerVaultCall(new Request(`https://dashboard.example.test${CONTRACT.path}`, { method: 'POST', headers, body: text }), sent.functions)
  const body = await response.text()
  if (body) expect(response.headers.get('cache-control')).toBe('no-store')
  return { status: response.status, body: body ? JSON.parse(body) : null }
}

const calls = async (org: string) => (await db.query<{ n: number }>('select count(*)::int as n from public.vault_invocations where org_id = $1', [org])).rows[0]!.n
const asked = (name: string) => {
  const found = CONTRACT.answers.find((one) => one.name === name)!
  return { status: found.status, body: found.body }
}
const another = (requestId: string) => ({ ...CONTRACT.call, requestId })

/** How each answer of the contract is come by. */
const COMES_BY: Record<string, () => Promise<{ status: number; body: unknown }>> = {
  ok: async () => send({ bearer: (await consumer()).bearer }),
  malformed: async () => send({ bearer: (await consumer()).bearer, body: '{' }),
  'not-a-consumer': async () => send({ bearer: `Bearer ${crypto.randomUUID()}.${'a'.repeat(43)}` }),
  quota: async () => {
    const { bearer } = await consumer({ budget: 1 })
    await send({ bearer })
    return send({ bearer, body: another('request-0002') })
  },
  'no-right': async () => send({ bearer: (await consumer(null)).bearer }),
  revoked: async () => {
    const own = await consumer()
    await db.query('select public.vault_grant_revoke($1, $2)', [own.org, own.grant])
    return send({ bearer: own.bearer })
  },
  expired: async () => send({ bearer: (await consumer({ expiresIn: '-1 second' })).bearer }),
  disabled: async () => send({ bearer: (await consumer()).bearer, functions: [{ ...MEDIA_ANALYZE, disabled: true }] }),
  'unknown-function': async () => send({ bearer: (await consumer()).bearer, body: { ...CONTRACT.call, fn: 'vault://media/other' } }),
  conflict: async () => {
    const { bearer } = await consumer()
    await send({ bearer })
    return send({ bearer, body: { ...CONTRACT.call, input: { lines: [{ n: 1, from: 0, to: 2, text: 'other' }] } } })
  },
  'in-progress': async () => {
    const { bearer } = await consumer()
    let release: (value: unknown) => void = () => {}
    let began = () => {}
    const running = new Promise<void>((resolve) => (began = resolve))
    state.seat = seatOf(() => (began(), new Promise((resolve) => (release = resolve))))
    const first = send({ bearer })
    await running
    const second = await send({ bearer })
    release(OUTPUT)
    await first
    return second
  },
  unresolved: async () => {
    state.seat = seatOf(() => ({ kind: 'unavailable', detail: 'x' }))
    return send({ bearer: (await consumer()).bearer })
  },
  forgotten: async () => {
    const own = await consumer()
    await send({ bearer: own.bearer })
    await db.exec('alter table public.vault_invocations disable trigger vault_invocations_frozen')
    await db.query(`update public.vault_invocations set ended_at = ended_at - $2::int * interval '1 second' where org_id = $1`, [own.org, KEPT_ANSWER_MS / 1000])
    await db.exec('alter table public.vault_invocations enable trigger vault_invocations_frozen')
    expect(await forgetAnswer({ store: doorStore(databaseDoors(db)) }, { org: own.org, consumer: own.id, requestId: CONTRACT.call.requestId })).toBe(true)
    return send({ bearer: own.bearer })
  },
  length: async () => send({ length: null }),
  'too-large': async () => send({ length: String(CONTRACT.limits.bodyBytes + 1) }),
  'bad-input': async () => send({ bearer: (await consumer()).bearer, body: { ...CONTRACT.call, input: { lines: [] } } }),
  'too-many': async () => {
    for (let n = 0; n < CONTRACT.limits.callsPerMinute; n += 1) await send({ address: '192.0.2.1' })
    return send({ address: '192.0.2.1' })
  },
  failed: async () => {
    state.seat = null
    return send({ bearer: (await consumer()).bearer })
  },
  'bad-output': async () => {
    state.seat = seatOf(() => ({ moments: [] }))
    return send({ bearer: (await consumer()).bearer })
  },
  unavailable: async () => {
    state.down = true
    return send({ bearer: `Bearer ${crypto.randomUUID()}.${'a'.repeat(43)}` })
  },
}

describe('the contract a runtime is written against', () => {
  it('names every answer there is, once, with the door’s own status', () => {
    const whys = CONTRACT.answers.slice(1).map((one) => String(one.body.why))
    expect([...whys].sort()).toEqual(Object.keys(STATUS).sort())
    for (const one of CONTRACT.answers.slice(1)) expect(one.status, one.name).toBe(STATUS[one.body.why as keyof typeof STATUS])
    expect(CONTRACT.answers.map((one) => one.name)).toEqual(Object.keys(COMES_BY))
  })

  it.each(CONTRACT.answers.map((one) => one.name))('%s', async (name) => {
    expect(await COMES_BY[name]!()).toEqual(asked(name))
  })

  it('takes a body at its bound', async () => {
    const { bearer } = await consumer()
    const body = JSON.stringify(CONTRACT.call).padEnd(CONTRACT.limits.bodyBytes, ' ')
    expect((await send({ bearer, body })).status).toBe(200)
  })
})

describe('the door', () => {
  it('is closed until its setting is there, and says nothing', async () => {
    vi.stubEnv('VAULT_CALL_DOOR', '')
    const own = await consumer()
    expect(await send({ bearer: own.bearer })).toEqual({ status: 404, body: null })
    expect(await calls(own.org)).toBe(0)
  })

  it('a paid standalone request: runs, is charged once, and takes the organization from the consumer’s row alone', async () => {
    const own = await consumer()
    const other = await consumer()
    expect((await send({ bearer: own.bearer, headers: { 'x-org-id': other.org } })).status).toBe(200)
    expect((await send({ bearer: own.bearer, body: { ...CONTRACT.call, org: other.org } })).body).toEqual({ ok: false, why: 'malformed' })
    expect([await calls(own.org), await calls(other.org)]).toEqual([1, 0])
  })

  it('another tenant’s grant: a consumer of ours cannot call on it', async () => {
    const theirs = await consumer()
    const ours = await consumer(null)
    expect((await send({ bearer: ours.bearer })).body).toEqual({ ok: false, why: 'no-right' })
    expect(await calls(theirs.org)).toBe(0)
  })

  it.each([
    ['a consumer’s id with another’s secret', (a: Awaited<ReturnType<typeof consumer>>, b: typeof a) => `Bearer ${a.id}.${b.secret}`],
    ['an unknown id with a real secret', (a: Awaited<ReturnType<typeof consumer>>) => `Bearer ${crypto.randomUUID()}.${a.secret}`],
    ['the digest in the secret’s place', (a: Awaited<ReturnType<typeof consumer>>) => `Bearer ${a.id}.${'0'.repeat(43)}`],
    ['no credential', () => null],
  ])('refuses %s with the one word', async (_name, bearer) => {
    const [a, b] = [await consumer(), await consumer()]
    expect(await send({ bearer: bearer(a, b) })).toEqual(asked('not-a-consumer'))
    expect(await calls(a.org)).toBe(0)
  })

  it('refuses a revoked consumer with the same word', async () => {
    const own = await consumer()
    await db.query('select public.vault_consumer_revoke($1, $2)', [own.org, own.id])
    expect(await send({ bearer: own.bearer })).toEqual(asked('not-a-consumer'))
  })

  it('an old unexpired managed pass after a takeover: the model gateway’s pass and an agent’s credentials buy nothing and leave no record', async () => {
    vi.stubEnv('TOKEN_ENCRYPTION_KEY', randomBytes(32).toString('base64'))
    const own = await consumer()
    const pass = sealPass(own.org, crypto.randomUUID())
    expect(await send({ bearer: `Bearer ${pass}` })).toEqual(asked('not-a-consumer'))
    expect(await send({ bearer: `Bearer ${own.id}.${pass.slice(0, 43)}` })).toEqual(asked('not-a-consumer'))
    const pair = (await crypto.subtle.generateKey({ name: 'Ed25519' }, true, ['sign', 'verify'])) as CryptoKeyPair
    const body = JSON.stringify(CONTRACT.call)
    const moment = String(Date.now())
    const signature = await crypto.subtle.sign({ name: 'Ed25519' }, pair.privateKey, signedBytes(AGENT_WIRE, moment, new TextEncoder().encode(body)))
    const headers = { [AGENT_WIRE.timestampHeader]: moment, [AGENT_WIRE.signatureHeader]: toBase64Url(new Uint8Array(signature)) }
    expect(await send({ body, headers })).toEqual(asked('not-a-consumer'))
    expect(await calls(own.org)).toBe(0)
  })

  it('answers a consumer of kind server though no agent was ever let in for its organization', async () => {
    const own = await consumer()
    await db.query(`update public.vault_consumers set kind = 'server' where id = $1`, [own.id])
    expect((await db.query('select * from public.ops_agents')).rows).toEqual([])
    expect((await send({ bearer: own.bearer })).status).toBe(200)
  })

  it('allows each organization so many calls a minute, whatever address they come from', async () => {
    const own = await consumer({ budget: 100 })
    for (let n = 0; n < CONTRACT.limits.callsPerMinute; n += 1) expect((await send({ bearer: own.bearer, body: another(`request-${1000 + n}`) })).status).toBe(200)
    expect(await send({ bearer: own.bearer, body: another('request-9999') })).toEqual(asked('too-many'))
  }, 60_000)

  it('keeps not one word of the excerpt in the database or the log', async () => {
    const said = vi.spyOn(console, 'warn')
    const own = await consumer()
    await send({ bearer: own.bearer, body: { ...CONTRACT.call, input: { lines: [{ n: 1, from: 0, to: 2, text: 'the private sentence' }] } } })
    for (const table of ['vault_consumers', 'vault_grants', 'vault_invocations']) {
      expect(JSON.stringify((await db.query(`select * from public.${table}`)).rows)).not.toContain('private sentence')
    }
    expect(JSON.stringify([said.mock.calls, state.troubles])).not.toContain('private sentence')
  })

  it('keeps only the digest of a secret', async () => {
    const own = await consumer()
    const { rows } = await db.query<{ secret_digest: string }>('select secret_digest from public.vault_consumers where id = $1', [own.id])
    expect(rows[0]!.secret_digest).toBe(await digestOfSecret(own.secret))
    expect(rows[0]!.secret_digest).not.toContain(own.secret)
  })
})
