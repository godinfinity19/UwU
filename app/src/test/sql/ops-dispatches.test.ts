import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, type TestUser } from './harness'
import { asProvider, setLimits, TERMS, wantEnd, wantServer } from './ops-orders'
import { retire } from './ops-retire'

/**
 * The receipt the program that holds a provider's key adds before it sends a command (migration 0035, ADR-190; 0061,
 * ADR-249). One statement, in the database's clock, finds the intent reserved, its lease running, its generation
 * current, the product's wish behind it and the ceiling above it, and adds the receipt; a second command for the same
 * intent is a repeat and reaches no provider. What the provider answered is written on the receipt, and the journal
 * takes its word from there.
 */

type Dispatch = {
  verdict: string
  intent_id: number | null
  org_id: string | null
  provider: string | null
  product: string | null
  region: string | null
  monthly_cents: number | null
  reference: string | null
}
type Held = { server: string; intent: number; claim: number }
type Kind = 'create' | 'cancel' | 'reinstall'

const PERMISSION_DENIED = '42501'
const CHECK_VIOLATION = '23514'
const UNIQUE_VIOLATION = '23505'

let db: PGlite
let user: TestUser
let orgId: string
let otherOrgId: string
let references = 1000

const serve = <T>(fn: () => Promise<T>): Promise<T> => asServiceRole(db, fn)
const provider = <T>(fn: () => Promise<T>): Promise<T> => asProvider(db, fn)

/** Rust Ops' own role, through the journal's doors (0033). */
async function ops<T>(fn: () => Promise<T>): Promise<T> {
  await db.exec('set role uwu_ops')
  try {
    return await fn()
  } finally {
    await db.exec('reset role')
  }
}

async function orgOf(person: TestUser): Promise<string> {
  const res = await db.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [person.id])
  return res.rows[0]?.org_id ?? ''
}

/** A server adopted at generation 1 that nobody asked anything of. */
async function adopted(org = orgId): Promise<string> {
  const made = await serve(() =>
    db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [org]),
  )
  const server = made.rows[0]?.id ?? ''
  await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
  return server
}

async function reserve(server: string, kind: Kind, { generation = 1, attemptNo = 1 } = {}): Promise<Held> {
  const { rows } = await ops(() =>
    db.query<{ verdict: string; intent_id: number; claim_version: number }>(
      `select * from public.ops_reserve($1, $2, $3, $4, 'ops-a', 120)`,
      [server, generation, kind, attemptNo],
    ),
  )
  const row = rows[0]
  if (row?.verdict !== 'reserved') throw new Error(`expected a reservation, got ${row?.verdict ?? 'nothing'}`)
  return { server, intent: row.intent_id, claim: row.claim_version }
}

async function dispatch(server: string, kind: string = 'create', { generation = 1, attemptNo = 1 } = {}): Promise<Dispatch> {
  const { rows } = await provider(() =>
    db.query<Dispatch>(`select * from public.ops_dispatch_once($1, $2, $3, $4)`, [server, generation, kind, attemptNo]),
  )
  const row = rows[0]
  if (!row) throw new Error('ops_dispatch_once returned no row')
  return row
}

const verdictOf = async (server: string, kind: Kind, at = {}): Promise<string> => (await dispatch(server, kind, at)).verdict

async function answer(intent: number, said: string, reference: string | null, endsOn: string | null = null): Promise<boolean | undefined> {
  const { rows } = await provider(() =>
    db.query<{ written: boolean }>(`select public.ops_dispatch_answer($1, $2, $3, $4) as written`, [intent, said, reference, endsOn]),
  )
  return rows[0]?.written
}

/** Takes back a receipt whose command did not leave after all, as its sender: whether none is left. */
async function back(intent: number): Promise<boolean | undefined> {
  const { rows } = await provider(() => db.query<{ gone: boolean }>(`select public.ops_dispatch_back($1) as gone`, [intent]))
  return rows[0]?.gone
}

const settle = (held: Held, outcome: string, reference: string | null) =>
  ops(() => attempt(db, `select public.ops_settle($1, $2, $3, $4)`, [held.intent, held.claim, outcome, reference]))

const receiptsOf = async (intent: number) =>
  (await serve(() => db.query(`select intent_id, org_id from public.ops_dispatches where intent_id = $1`, [intent]))).rows

/** A server the product asked for, with a `create` reserved for attempt 1. */
async function asked(org = orgId, terms = {}): Promise<Held> {
  const server = await adopted(org)
  await wantServer(db, server, terms)
  return reserve(server, 'create')
}

/** A server its provider took the order of, under the reference this answers. */
async function ordered(org = orgId, terms = {}): Promise<Held & { reference: string }> {
  const held = await asked(org, terms)
  const reference = String((references += 1))
  await dispatch(held.server)
  await answer(held.intent, 'accepted', reference)
  await settle(held, 'accepted', reference)
  return { ...held, reference }
}

/** Puts a server at a stage since `hours` ago, as no door would. */
async function standAt(server: string, stage: string, hours = 0): Promise<void> {
  await db.exec('alter table public.ops_allocations disable trigger user')
  await db.query(`update public.ops_allocations set stage = $2, moved_at = now() - make_interval(hours => $3) where server_id = $1`, [
    server,
    stage,
    hours,
  ])
  await db.exec('alter table public.ops_allocations enable trigger user')
}

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'dispatch@example.com')
  orgId = await orgOf(user)
  // a second organization, so a receipt filed or counted under the wrong one shows
  otherOrgId = await orgOf(await createUser(db, 'other@example.com'))
})

beforeEach(async () => {
  await setLimits(db)
})

afterAll(async () => {
  await db.close()
})

describe('a command for a reserved intent', () => {
  it('is dispatched once, under the intent’s own organization and on the terms asked for: the second is a repeat', async () => {
    const { server, intent } = await asked()
    expect(await dispatch(server)).toEqual({
      verdict: 'dispatch',
      intent_id: intent,
      org_id: orgId,
      provider: TERMS.provider,
      product: TERMS.product,
      region: TERMS.region,
      monthly_cents: TERMS.monthlyCents,
      reference: null,
    })
    expect(await dispatch(server)).toMatchObject({ verdict: 'repeat', intent_id: intent, org_id: orgId, product: null })
    expect(await receiptsOf(intent)).toEqual([{ intent_id: intent, org_id: orgId }])
  })

  it('is still a repeat once the intent was settled', async () => {
    const { server } = await ordered()
    expect(await verdictOf(server, 'create')).toBe('repeat')
  })

  it('that acts on a server names the one its accepted order made', async () => {
    const { server, reference } = await ordered()
    await wantEnd(db, server)
    await reserve(server, 'cancel')
    expect(await dispatch(server, 'cancel')).toMatchObject({ verdict: 'dispatch', provider: 'contabo', reference, product: null })
  })
})

describe('a command the journal does not hold', () => {
  it('finds no intent nobody reserved', async () => {
    const { server } = await asked()
    expect(await dispatch(server, 'create', { attemptNo: 2 })).toMatchObject({ verdict: 'unreserved', intent_id: null, org_id: null })
    expect(await verdictOf(server, 'cancel')).toBe('unreserved')
  })

  it('is stale under a generation that moved', async () => {
    const { server, intent } = await asked()
    await retire(db, server)
    expect(await dispatch(server)).toMatchObject({ verdict: 'stale', intent_id: intent, org_id: orgId })
    expect(await receiptsOf(intent)).toEqual([])
  })

  it('is unreserved once its lease ended, by the database’s clock', async () => {
    const { server, intent } = await asked()
    await db.query(`update public.ops_intents set leased_until = now() - interval '1 second' where id = $1`, [intent])
    expect(await verdictOf(server, 'create')).toBe('unreserved')
    expect(await receiptsOf(intent)).toEqual([])
  })

  it('is unreserved once it was settled without a receipt', async () => {
    const held = await asked()
    await settle(held, 'unknown', null)
    expect(await verdictOf(held.server, 'create')).toBe('unreserved')
  })

  it('refuses a command it does not know', async () => {
    const { server } = await asked()
    const sent = await provider(() => attempt(db, `select * from public.ops_dispatch_once($1, 1, 'delete', 1)`, [server]))
    expect(sent).toMatchObject({ ok: false, code: '22023' })
  })

  it('is not counted under an isolation that would hide the turn before it', async () => {
    const { server } = await asked()
    await db.exec('begin isolation level repeatable read')
    const sent = await attempt(db, `select * from public.ops_dispatch_once($1, 1, 'create', 1)`, [server])
    await db.exec('rollback')
    expect(sent).toMatchObject({ ok: false, code: '25000' })
  })
})

describe('a command the product did not ask for', () => {
  it('is unwanted when nothing was asked of the server', async () => {
    const server = await adopted()
    const { intent } = await reserve(server, 'create')
    expect(await dispatch(server)).toMatchObject({ verdict: 'unwanted', product: null })
    expect(await receiptsOf(intent)).toEqual([])
  })

  it('is unwanted when the server was asked for without its terms', async () => {
    const server = await adopted()
    await db.query(`select public.ops_desire($1, $2, 1, 'running')`, [server, orgId])
    await reserve(server, 'create')
    expect(await verdictOf(server, 'create')).toBe('unwanted')
  })

  it('is unwanted when it is the opposite of what was asked', async () => {
    const server = await adopted()
    await wantEnd(db, server)
    await reserve(server, 'create')
    expect(await verdictOf(server, 'create')).toBe('unwanted')
    const kept = await ordered()
    await reserve(kept.server, 'cancel')
    expect(await verdictOf(kept.server, 'cancel')).toBe('unwanted')
  })

  it('is unwanted when it was asked for under a generation before this one', async () => {
    const server = await adopted()
    await wantServer(db, server)
    const generation = await retire(db, server)
    await reserve(server, 'create', { generation })
    expect(await verdictOf(server, 'create', { generation })).toBe('unwanted')
  })

  it('orders what was asked, whatever the server’s record says since', async () => {
    const { server } = await asked()
    await serve(() => db.query(`update public.managed_servers set plan = 'V158', region = 'JPN' where id = $1`, [server]))
    expect(await dispatch(server)).toMatchObject({ verdict: 'dispatch', product: TERMS.product, region: TERMS.region })
  })

  it('buys no second server beside one that is there already', async () => {
    const held = await asked()
    await serve(() => db.query(`update public.managed_servers set hostname = '203.0.113.9' where id = $1`, [held.server]))
    expect(await verdictOf(held.server, 'create')).toBe('has-address')
    expect(await receiptsOf(held.intent)).toEqual([])
  })
})

describe('an end or a wipe', () => {
  it('is unordered for a server whose order nobody took', async () => {
    const server = await adopted()
    await wantEnd(db, server)
    await reserve(server, 'cancel')
    expect(await verdictOf(server, 'cancel')).toBe('unordered')
  })

  it('is held while the server is its customer’s, unless the end was asked for all the same', async () => {
    const { server } = await ordered()
    await wantEnd(db, server)
    await standAt(server, 'self_managed')
    await reserve(server, 'cancel')
    expect(await verdictOf(server, 'cancel')).toBe('held')
    await wantEnd(db, server, { thoughHanded: true })
    expect(await verdictOf(server, 'cancel')).toBe('dispatch')
  })

  it('wipes within a day of its approval, and is held after', async () => {
    const { server } = await ordered()
    await standAt(server, 'restore_approved', 25)
    await reserve(server, 'reinstall')
    expect(await verdictOf(server, 'reinstall')).toBe('held')
    await standAt(server, 'restore_approved', 23)
    expect(await verdictOf(server, 'reinstall')).toBe('dispatch')
  })
})

describe('the ceiling', () => {
  const COUNTED = { servers: 1000, monthlyCents: 10_000_000, ordersADay: 1000, ordersADayEach: 1000 }
  const bought = async () =>
    (await db.query<{ n: number }>(`select count(*)::int as n from public.ops_dispatches where kind = 'create' and answer is distinct from 'refused'`)).rows[0]?.n ?? 0
  const cost = async () =>
    (await db.query<{ n: number }>(`select coalesce(sum(monthly_cents), 0)::int as n from public.ops_dispatches where answer is distinct from 'refused'`)).rows[0]?.n ?? 0
  const kept = async () =>
    (await db.query<{ n: number }>(`select count(*)::int as n from public.ops_dispatches where kind = 'create' and answer is distinct from 'refused'`)).rows[0]?.n ?? 0

  it('is nothing at all until its owner writes one', async () => {
    await db.exec(`delete from public.ops_limits`)
    const { server, intent } = await asked()
    expect(await verdictOf(server, 'create')).toBe('ceiling')
    expect(await receiptsOf(intent)).toEqual([])
  })

  it('holds the servers, the month’s cost and the day’s orders over every organization', async () => {
    const spent = { servers: await kept(), monthlyCents: await cost(), ordersADay: await bought() }
    for (const [limit, room] of [
      ['servers', 1],
      ['monthlyCents', TERMS.monthlyCents],
      ['ordersADay', 1],
    ] as const) {
      const first = await asked()
      const second = await asked(otherOrgId)
      await setLimits(db, { ...COUNTED, [limit]: spent[limit] + room })
      expect([await verdictOf(first.server, 'create'), await verdictOf(second.server, 'create')], limit).toEqual(['dispatch', 'ceiling'])
      spent.servers += 1
      spent.monthlyCents += TERMS.monthlyCents
      spent.ordersADay += 1
    }
  })

  it('holds one organization’s orders of a day and leaves another’s', async () => {
    const theirs = (await db.query<{ n: number }>(`select count(*)::int as n from public.ops_dispatches where kind = 'create' and org_id = $1`, [orgId])).rows[0]?.n ?? 0
    await setLimits(db, { ...COUNTED, ordersADayEach: theirs })
    expect(await verdictOf((await asked()).server, 'create')).toBe('ceiling')
    expect(await verdictOf((await asked(otherOrgId)).server, 'create')).toBe('dispatch')
  })

  it('counts what a provider refused in its own organization’s day, and in nobody else’s', async () => {
    const before = await bought()
    const theirs = async (org: string) =>
      (await db.query<{ n: number }>(`select count(*)::int as n from public.ops_dispatches where kind = 'create' and org_id = $1`, [org])).rows[0]?.n ?? 0
    await setLimits(db, { ...COUNTED, ordersADayEach: (await theirs(orgId)) + 1 })
    const refused = await asked()
    await dispatch(refused.server)
    expect(await bought()).toBe(before + 1)
    await answer(refused.intent, 'refused', null)
    expect(await bought()).toBe(before)
    expect(await verdictOf((await asked()).server, 'create')).toBe('ceiling')
    await setLimits(db, { ...COUNTED, ordersADay: before + 1 })
    expect(await verdictOf((await asked(otherOrgId)).server, 'create')).toBe('dispatch')
  })

  it('holds one organization’s ends of a day and leaves another’s', async () => {
    const ending = await ordered()
    const other = await ordered(otherOrgId)
    for (const { server } of [ending, other]) {
      await wantEnd(db, server)
      await reserve(server, 'cancel')
    }
    const theirs = (await db.query<{ n: number }>(`select count(*)::int as n from public.ops_dispatches where kind = 'cancel' and org_id = $1`, [orgId])).rows[0]?.n ?? 0
    await setLimits(db, { endsADayEach: theirs })
    expect(await verdictOf(ending.server, 'cancel')).toBe('ceiling')
    expect(await verdictOf(other.server, 'cancel')).toBe('dispatch')
  })

  it('frees a server only when its order was turned down or its last day is over', async () => {
    const turnedDown = await asked()
    await dispatch(turnedDown.server)
    const full = { servers: await kept() }
    await setLimits(db, full)
    const next = await asked()
    expect(await verdictOf(next.server, 'create')).toBe('ceiling')
    await answer(turnedDown.intent, 'refused', null)
    expect(await verdictOf(next.server, 'create')).toBe('dispatch')

    await setLimits(db)
    const ending = await ordered()
    await wantEnd(db, ending.server)
    const end = await reserve(ending.server, 'cancel')
    await dispatch(ending.server, 'cancel')
    await setLimits(db, { servers: await kept() })
    const last = await asked()
    await answer(end.intent, 'accepted', ending.reference, new Date(Date.now() + 86_400_000 * 20).toISOString().slice(0, 10))
    expect(await verdictOf(last.server, 'create')).toBe('ceiling')
    await db.query(`update public.ops_dispatches set ends_on = current_date - 1 where intent_id = $1`, [end.intent])
    expect(await verdictOf(last.server, 'create')).toBe('dispatch')
  })

  it('counts the ends and the wipes of a day on their own', async () => {
    const today = async (kind: Kind) => (await db.query<{ n: number }>(`select count(*)::int as n from public.ops_dispatches where kind = $1`, [kind])).rows[0]?.n ?? 0
    await setLimits(db, { endsADay: await today('cancel'), wipesADay: await today('reinstall') })
    const ending = await ordered()
    await wantEnd(db, ending.server)
    await reserve(ending.server, 'cancel')
    expect(await verdictOf(ending.server, 'cancel')).toBe('ceiling')
    const wiped = await ordered()
    await standAt(wiped.server, 'restore_approved')
    await reserve(wiped.server, 'reinstall')
    expect(await verdictOf(wiped.server, 'reinstall')).toBe('ceiling')
  })
})

describe('what the provider answered', () => {
  it('is written once: the same again is true, another word is not', async () => {
    const { server, intent } = await asked()
    expect(await answer(intent, 'accepted', '7001')).toBe(false)
    await dispatch(server)
    expect(await answer(intent, 'accepted', '7001')).toBe(true)
    expect(await answer(intent, 'accepted', '7001')).toBe(true)
    expect(await answer(intent, 'refused', null)).toBe(false)
    expect(await answer(intent, 'accepted', '7002')).toBe(false)
  })

  it('names a server no other allocation ordered', async () => {
    const { reference } = await ordered()
    const { server, intent } = await asked(otherOrgId)
    await dispatch(server)
    const taken = await provider(() => attempt(db, `select public.ops_dispatch_answer($1, 'accepted', $2)`, [intent, reference]))
    expect(taken).toMatchObject({ ok: false, code: UNIQUE_VIOLATION })
  })

  it('carries a last day for an accepted end, and for nothing else', async () => {
    const { server, reference } = await ordered()
    await wantEnd(db, server)
    const { intent } = await reserve(server, 'cancel')
    await dispatch(server, 'cancel')
    const dayless = await provider(() => attempt(db, `select public.ops_dispatch_answer($1, 'accepted', $2)`, [intent, reference]))
    expect(dayless).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await answer(intent, 'accepted', reference, '2027-02-01')).toBe(true)
    const next = await asked()
    await dispatch(next.server)
    const ending = await provider(() => attempt(db, `select public.ops_dispatch_answer($1, 'accepted', '7003', '2027-02-01')`, [next.intent]))
    expect(ending).toMatchObject({ ok: false, code: CHECK_VIOLATION })
  })

  it('is the journal’s word: accepted under that reference, or refused, and nothing said before it', async () => {
    const held = await asked()
    expect(await settle(held, 'accepted', '7010')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    await dispatch(held.server)
    expect(await settle(held, 'accepted', '7010')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await settle(held, 'refused', null)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    await answer(held.intent, 'accepted', '7010')
    expect(await settle(held, 'accepted', '7011')).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await settle(held, 'refused', null)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await settle(held, 'accepted', '7010')).toMatchObject({ ok: true })
  })

  it('is refused only as its provider refused it: a command with no receipt never reached one', async () => {
    const held = await asked()
    expect(await settle(held, 'refused', null)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    await dispatch(held.server)
    await answer(held.intent, 'refused', null)
    expect(await settle(held, 'refused', null)).toMatchObject({ ok: true })
  })
})

describe('a command turned down before it left', () => {
  const written = async (held: Held, outcome: string) =>
    (
      await ops(() =>
        db.query<{ written: boolean }>(`select public.ops_settle($1, $2, $3, null) as written`, [held.intent, held.claim, outcome]),
      )
    ).rows[0]?.written

  it('gives its attempt back, to be asked again as if it never was', async () => {
    const held = await asked()
    expect(await written({ ...held, claim: held.claim + 1 }, 'turned_down')).toBe(false)
    expect(await written(held, 'turned_down')).toBe(true)
    expect(await written(held, 'turned_down')).toBe(false)
    const again = await reserve(held.server, 'create')
    expect(again.intent).toBeGreaterThan(held.intent)
    expect(await verdictOf(held.server, 'create')).toBe('dispatch')
  })

  it('gives it back when what came of it was not known, and not once its lease is over', async () => {
    const unheard = await asked()
    expect(await written(unheard, 'unknown')).toBe(true)
    expect(await written(unheard, 'turned_down')).toBe(true)
    const late = await asked()
    await db.query(`update public.ops_intents set leased_until = now() - interval '1 second' where id = $1`, [late.intent])
    expect(await written(late, 'turned_down')).toBe(false)
  })

  it('is never one the journal already knows the end of', async () => {
    const settled = await asked()
    await db.query(`update public.ops_intents set outcome = 'refused', settled_at = now() where id = $1`, [settled.intent])
    expect(await written(settled, 'turned_down')).toBe(false)
    expect((await db.query(`select outcome from public.ops_intents where id = $1`, [settled.intent])).rows).toEqual([{ outcome: 'refused' }])
  })

  it('has no receipt: its sender hands it back first, and never one that was answered', async () => {
    const held = await asked()
    expect(await back(held.intent)).toBe(true)
    await dispatch(held.server)
    expect(await settle(held, 'turned_down', null)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await back(held.intent)).toBe(true)
    expect(await receiptsOf(held.intent)).toEqual([])
    expect(await verdictOf(held.server, 'create')).toBe('dispatch')
    await answer(held.intent, 'refused', null)
    expect(await back(held.intent)).toBe(false)
    expect(await receiptsOf(held.intent)).toHaveLength(1)
    expect(await settle(held, 'turned_down', null)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
  })
})

describe('an answer nobody heard', () => {
  const found = async (intent: number, said: string, reference: string | null) =>
    (
      await db.query<{ word: string }>(`select public.ops_dispatch_found($1, $2, $3, null, $4, 'seen in the provider''s panel') as word`, [
        intent,
        said,
        reference,
        user.id,
      ])
    ).rows[0]?.word

  it('is a person’s to say, once, on the receipt and in the journal at once', async () => {
    const held = await asked()
    await settle(held, 'unknown', null)
    expect(await found(held.intent, 'refused', null)).toBe('unsent')

    const sent = await asked()
    await dispatch(sent.server)
    expect(await found(sent.intent, 'accepted', '7020')).toBe('settled')
    await settle(sent, 'unknown', null)
    expect(await found(sent.intent, 'accepted', '7020')).toBe('written')
    expect(await found(sent.intent, 'refused', null)).toBe('settled')
    expect(await found(0, 'refused', null)).toBe('unknown')
    const { rows } = await db.query(
      `select i.outcome, i.provider_ref, d.answer, d.found_by, d.found_why from public.ops_intents i join public.ops_dispatches d on d.intent_id = i.id where i.id = $1`,
      [sent.intent],
    )
    expect(rows).toEqual([
      { outcome: 'accepted', provider_ref: '7020', answer: 'accepted', found_by: user.id, found_why: 'seen in the provider\'s panel' },
    ])
  })

  it('needs who looked and why', async () => {
    const { intent } = await asked()
    for (const [by, why] of [
      [null, 'looked'],
      [user.id, null],
    ]) {
      const said = await attempt(db, `select public.ops_dispatch_found($1, 'refused', null, null, $2, $3)`, [intent, by, why])
      expect(said).toMatchObject({ ok: false, code: '22023' })
    }
  })
})

describe('what the sender knows of a server', () => {
  it('is every command and how far it got', async () => {
    const { server, reference } = await ordered()
    await wantEnd(db, server)
    await reserve(server, 'cancel')
    const { rows } = await provider(() =>
      db.query(`select generation, kind, attempt, outcome, sent, answer, reference from public.ops_dispatches_of($1)`, [server]),
    )
    expect(rows).toEqual([
      { generation: 1, kind: 'create', attempt: 1, outcome: 'accepted', sent: true, answer: 'accepted', reference },
      { generation: 1, kind: 'cancel', attempt: 1, outcome: 'reserved', sent: false, answer: null, reference: null },
    ])
  })

  it('keeps the provider’s address of a managed server on its record, and nothing but one host’s', async () => {
    const server = await adopted()
    const keep = (address: string) => provider(() => attempt(db, `select public.ops_server_address($1, $2)`, [server, address]))
    expect(await keep('192.0.2.10')).toMatchObject({ ok: true })
    expect(await keep('192.0.2.0/24')).toMatchObject({ ok: false, code: '22023' })
    const { rows } = await db.query(`select hostname from public.managed_servers where id = $1`, [server])
    expect(rows).toEqual([{ hostname: '192.0.2.10' }])
  })
})

describe('a wish to end a server', () => {
  it('moves on with the server’s generation, and a wish to have one stays behind', async () => {
    const wishOf = async (server: string) => (await db.query(`select generation, desired from public.ops_desires where server_id = $1`, [server])).rows
    const ending = await adopted()
    await wantEnd(db, ending)
    const kept = await adopted()
    await wantServer(db, kept)
    await retire(db, ending)
    await retire(db, kept)
    expect(await wishOf(ending)).toEqual([{ generation: 2, desired: 'ended' }])
    expect(await wishOf(kept)).toEqual([{ generation: 1, desired: 'running' }])
  })

  it('takes no terms, and a server is asked for on all of them or none', async () => {
    const server = await adopted()
    const wish = (words: string) => attempt(db, `select public.ops_desire($1, $2, 1, ${words})`, [server, orgId])
    expect(await wish(`'ended', 'contabo', 'V153', 'EU', 600, 'payment-1'`)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await wish(`'running', 'contabo', 'V153', 'EU', 600`)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await wish(`'running', 'contabo', 'V153', 'EU', 0, 'payment-1'`)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
    expect(await wish(`'running', p_though_handed => true`)).toMatchObject({ ok: false, code: CHECK_VIOLATION })
  })
})

describe('who reaches the receipts and the limits', () => {
  it('lets the site’s server read both and write neither, not even through a door', async () => {
    const { server, intent } = await ordered()
    expect(await receiptsOf(intent)).toHaveLength(1)
    expect(await serve(() => attempt(db, `select * from public.ops_limits`))).toMatchObject({ ok: true })
    for (const sql of [
      `select * from public.ops_dispatch_once('${server}', 1, 'create', 1)`,
      `select public.ops_dispatch_answer(${intent}, 'refused', null)`,
      `select public.ops_dispatch_found(${intent}, 'refused', null, null, '${user.id}', 'looked')`,
      `select public.ops_agent_open('${server}', 1, 60)`,
      `delete from public.ops_dispatches where intent_id = ${intent}`,
      `update public.ops_dispatches set answer = null`,
      `update public.ops_limits set servers = 100`,
      `insert into public.ops_limits values (true, 9, 9, 9, 9, 9, 9, 9)`,
    ]) {
      expect(await serve(() => attempt(db, sql)), sql).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })

  it('gives the sender its doors and no table, and Rust Ops none of those that send or answer', async () => {
    const { rows } = await db.query<{ name: string }>(
      `select p.proname as name from pg_proc p
        where p.pronamespace = 'public'::regnamespace and has_function_privilege('uwu_provider', p.oid, 'execute')
          and not has_function_privilege('public', p.oid, 'execute') order by 1`,
    )
    expect(rows.map((row) => row.name)).toEqual([
      'ops_agent_open',
      'ops_dispatch_answer',
      'ops_dispatch_back',
      'ops_dispatch_once',
      'ops_dispatches_of',
      'ops_host_seen',
      'ops_server_address',
    ])
    const tables = await db.query(
      `select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v')
         and has_table_privilege('uwu_provider', c.oid, 'SELECT,INSERT,UPDATE,DELETE')`,
    )
    expect(tables.rows).toEqual([])
    for (const name of rows.map((row) => row.name).filter((name) => name !== 'ops_host_seen')) {
      const theirs = await db.query(
        `select 1 from pg_proc p where p.proname = $1 and p.pronamespace = 'public'::regnamespace and has_function_privilege('uwu_ops', p.oid, 'execute')`,
        [name],
      )
      expect(theirs.rows, name).toEqual([])
    }
  })

  it('lets no page or visitor call the door or read a receipt', async () => {
    const { server } = await asked()
    for (const as of [<T>(fn: () => Promise<T>) => asAnon(db, fn), <T>(fn: () => Promise<T>) => asUser(db, user, fn)]) {
      expect(await as(() => attempt(db, `select * from public.ops_dispatch_once($1, 1, 'create', 1)`, [server]))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      expect(await as(() => attempt(db, `select * from public.ops_dispatches`))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      expect(await as(() => attempt(db, `select * from public.ops_limits`))).toMatchObject({ ok: false, code: PERMISSION_DENIED })
    }
  })
})
