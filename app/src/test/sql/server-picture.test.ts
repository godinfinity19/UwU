import { randomBytes } from 'node:crypto'

import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { asAnon, asServiceRole, asUser, attempt, createUser, freshDatabase, readMigration, type TestUser } from './harness'
import { moveServer } from './ops-move'
import { settleAs, type Outcome } from './ops-orders'
import { issueRelease } from './ops-release'
import { bootHost, reinstall, reportBehind } from './ops-report'
import { retire } from './ops-retire'

/**
 * A managed server's row (`managed_servers`) as a picture of the journal (migration 0057): where the server stands is
 * drawn by the database each time the journal is written, so no door has to remember to say it, and a picture that
 * cannot be drawn never stops the journal.
 */

const PERMISSION_DENIED = '42501'
const MIGRATION = '0057_ops_server_picture.sql'

type Shown = { status: string; last_error: string | null }
type Picture = Shown & { ready: boolean }

/** One database's doors, so the walk can run on a second one built short of the migration. */
function journalOn(db: PGlite, orgId: string) {
  const ops = async <T>(fn: () => Promise<T>): Promise<T> => {
    await db.exec('set role uwu_ops')
    try {
      return await fn()
    } finally {
      await db.exec('reset role')
    }
  }

  const row = async (server: string) =>
    (
      await db.query<{ status: string; last_error: string | null; hostname: string | null; ready_at: Date | null; updated_at: Date }>(
        `select status, last_error, hostname, ready_at, updated_at from public.managed_servers where id = $1`,
        [server],
      )
    ).rows[0]!

  const shown = async (server: string): Promise<Picture> => {
    const found = await row(server)
    return { status: found.status, last_error: found.last_error, ready: found.ready_at !== null }
  }

  const order = async (org = orgId): Promise<string> => {
    const made = await asServiceRole(db, () =>
      db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [org]),
    )
    const server = made.rows[0]!.id
    await ops(() => db.query(`select public.ops_adopt($1)`, [server]))
    return server
  }

  const generationOf = async (server: string): Promise<number> =>
    (await db.query<{ generation: number }>(`select generation from public.ops_allocations where server_id = $1`, [server])).rows[0]!.generation

  const desire = async (server: string, desired: 'running' | 'ended'): Promise<void> => {
    await db.query(
      `select public.ops_desire(a.server_id, a.org_id, a.generation, $2) from public.ops_allocations a where a.server_id = $1`,
      [server, desired],
    )
  }

  const reserve = async (server: string, kind: 'create' | 'cancel', attemptNo = 1) => {
    const { rows } = await ops(async () =>
      db.query<{ verdict: string; intent_id: number; claim_version: number }>(`select * from public.ops_reserve($1, $2, $3, $4, 'ops-a', 120)`, [
        server,
        await generationOf(server),
        kind,
        attemptNo,
      ]),
    )
    if (rows[0]?.verdict !== 'reserved') throw new Error(`${kind} of ${server}: ${rows[0]?.verdict}`)
    return rows[0]
  }

  const settle = (intent: { intent_id: number; claim_version: number }, outcome: Outcome): Promise<boolean> => settleAs(db, intent, outcome)

  /** Ordered and taken by the provider. */
  const ordered = async (org = orgId): Promise<string> => {
    const server = await order(org)
    await desire(server, 'running')
    await settle(await reserve(server, 'create'), 'accepted')
    return server
  }

  const letIn = async (server: string): Promise<string> => {
    const key = randomBytes(32).toString('hex')
    const { rows } = await db.query<{ verdict: string }>(
      `select e.verdict from public.ops_allocations a, lateral public.ops_agent_open(a.server_id, a.generation, 60) o,
         lateral public.ops_agent_enroll(a.server_id, o.token, $2) e where a.server_id = $1`,
      [server, key],
    )
    if (rows[0]?.verdict !== 'enrolled') throw new Error(`a host of ${server}: ${rows[0]?.verdict}`)
    return key
  }

  const report = async (key: string, sequence: number, ended: string): Promise<string | undefined> =>
    (await asServiceRole(db, () => db.query<{ verdict: string }>(`select verdict from public.ops_release_report($1, $2, $3)`, [key, sequence, ended])))
      .rows[0]?.verdict

  const refuse = async (key: string, sequence: number): Promise<void> => {
    await asServiceRole(db, () => db.query(`select public.ops_release_refuse($1, $2, 'expired')`, [key, sequence]))
  }

  /** A release the product itself gave up on, since its customer's work never let it begin: its host never heard of it. */
  const putOff = async (server: string): Promise<void> => {
    const sequence = await issueRelease(db, server)
    await asServiceRole(db, () => db.query(`select public.ops_release_put_off($1, $2)`, [server, sequence]))
    const { rows } = await db.query<{ ended: string | null }>(`select ended from public.ops_releases where server_id = $1 and sequence = $2`, [
      server,
      sequence,
    ])
    if (rows[0]?.ended !== 'customer_busy') throw new Error(`release ${sequence} of ${server} ended ${rows[0]?.ended}`)
  }

  /** A release issued and its host's word on it. */
  const released = async (server: string, key: string, ended: string): Promise<number> => {
    const sequence = await issueRelease(db, server)
    await report(key, sequence, ended)
    return sequence
  }

  /** A server that runs: ordered, enrolled and its first release healthy. */
  const running = async (org = orgId): Promise<{ server: string; key: string }> => {
    const server = await ordered(org)
    const key = await letIn(server)
    await released(server, key, 'healthy')
    return { server, key }
  }

  const move = async (server: string, event: string, to: string): Promise<void> => {
    const { revision } = (
      await db.query<{ revision: number }>(`select revision from public.ops_allocations where server_id = $1`, [server])
    ).rows[0]!
    await reportBehind(db, server, revision, event, to)
    const verdict = await moveServer(db, server, revision, event, to)
    if (verdict !== 'moved') throw new Error(`${event} to ${to}: ${verdict}`)
  }

  const handOver = async (server: string): Promise<void> => {
    await move(server, 'request_handover', 'handover_requested')
    await move(server, 'intake_frozen', 'draining')
    await move(server, 'drained', 'sealed')
    await move(server, 'access_revoked', 'customer_setup')
    await move(server, 'customer_host_verified', 'self_managed')
  }

  return { ops, row, shown, order, ordered, running, desire, reserve, settle, letIn, report, refuse, putOff, released, move, handOver, generationOf }
}

let db: PGlite
let user: TestUser
let other: TestUser
let orgId: string
let otherOrgId: string
let j: ReturnType<typeof journalOn>

const orgOf = async (database: PGlite, person: TestUser): Promise<string> =>
  (await database.query<{ org_id: string }>(`select org_id from public.memberships where user_id = $1`, [person.id])).rows[0]!.org_id

beforeAll(async () => {
  db = await freshDatabase()
  user = await createUser(db, 'picture@example.test')
  other = await createUser(db, 'other-picture@example.test')
  orgId = await orgOf(db, user)
  otherOrgId = await orgOf(db, other)
  j = journalOn(db, orgId)
}, 60_000)

afterAll(async () => db.close())

const at = (status: string, last_error: string | null = null, ready = status === 'ready' || status === 'suspended' || status === 'error'): Picture => ({
  status,
  last_error,
  ready,
})

describe('one server through its whole life', () => {
  it('says at every step where it stands', async () => {
    const server = await j.order()
    await j.desire(server, 'running')
    expect(await j.shown(server), 'ordered').toEqual(at('requested'))

    const create = await j.reserve(server, 'create')
    expect(await j.shown(server), 'the order on its way').toEqual(at('requested'))
    await j.settle(create, 'accepted')
    await asServiceRole(db, () => db.query(`update public.managed_servers set hostname = '203.0.113.9' where id = $1`, [server]))
    expect(await j.shown(server), 'accepted by the provider').toEqual(at('provisioning'))

    const key = await j.letIn(server)
    expect(await j.shown(server), 'enrolled').toEqual(at('provisioning'))
    const first = await issueRelease(db, server)
    expect(await j.shown(server), 'the first release on its way').toEqual(at('provisioning'))
    await j.report(key, first, 'healthy')
    expect(await j.shown(server), 'first release healthy').toEqual(at('ready'))
    const readySince = (await j.row(server)).ready_at

    await j.released(server, key, 'rolled_back')
    expect(await j.shown(server), 'a release taken back').toEqual(at('ready', 'update_undone'))
    await j.refuse(key, await issueRelease(db, server))
    expect(await j.shown(server), 'a release refused').toEqual(at('ready', 'update_refused'))
    await j.released(server, key, 'stuck')
    expect(await j.shown(server), 'a release stuck').toEqual(at('error', 'update_failed'))
    await j.released(server, key, 'healthy')
    expect(await j.shown(server), 'healthy again').toEqual(at('ready'))
    expect((await j.row(server)).ready_at, 'ready since the first').toEqual(readySince)

    await j.move(server, 'request_handover', 'handover_requested')
    expect(await j.shown(server), 'handover asked').toEqual(at('ready'))
    await j.move(server, 'intake_frozen', 'draining')
    expect(await j.shown(server), 'draining').toEqual(at('ready'))
    await j.move(server, 'drained', 'sealed')
    expect(await j.shown(server), 'sealed').toEqual(at('ready'))
    await j.move(server, 'access_revoked', 'customer_setup')
    expect(await j.shown(server), 'access revoked').toEqual(at('ready'))
    await j.move(server, 'customer_host_verified', 'self_managed')
    expect(await j.shown(server), 'self managed').toEqual(at('ready'))

    await j.move(server, 'approve_restore', 'restore_approved')
    expect(await j.shown(server), 'asked back, nothing wiped yet').toEqual(at('ready'))
    await reinstall(db, server)
    expect(await j.shown(server), 'reinstalled').toEqual(at('provisioning'))
    const { revision } = (await db.query<{ revision: number }>(`select revision from public.ops_allocations where server_id = $1`, [server])).rows[0]!
    expect(await moveServer(db, server, revision, 'reinstall_submitted', 'rebuilding')).toBe('moved')
    expect(await j.shown(server), 'rebuilding').toEqual(at('provisioning'))
    expect(await bootHost(db, server)).toBe('later')
    await j.move(server, 'reinstall_verified', 'verifying')
    expect(await j.shown(server), 'verifying').toEqual(at('provisioning'))
    const rebuilt = await j.letIn(server)
    await j.released(server, rebuilt, 'healthy')
    expect(await j.shown(server), 'healthy, not yet restored').toEqual(at('provisioning'))
    await j.move(server, 'restored', 'ready_paused')
    expect(await j.shown(server), 'restored, waiting for resume').toEqual(at('suspended'))
    await j.move(server, 'resume', 'managed')
    expect(await j.shown(server), 'managed again').toEqual(at('ready'))
    expect((await j.row(server)).ready_at, 'ready since the new system, not the wiped one').not.toEqual(readySince)

    await j.desire(server, 'ended')
    expect(await j.shown(server), 'cancelled').toEqual(at('ready'))
    const cancel = await j.reserve(server, 'cancel')
    expect(await j.shown(server), 'the end on its way').toEqual(at('ready'))
    await j.settle(cancel, 'accepted')
    expect(await j.shown(server), 'ended').toEqual(at('retired', null, true))
    expect((await j.row(server)).hostname, 'the address is never drawn over').toBe('203.0.113.9')
  }, 60_000)

  it('says nothing more of a release that did not take, whichever way it ended, once the next one is healthy', async () => {
    const server = await j.ordered()
    const key = await j.letIn(server)
    await j.released(server, key, 'healthy')
    const ways: Record<string, () => Promise<unknown>> = {
      update_refused: async () => j.refuse(key, await issueRelease(db, server)),
      update_undone: () => j.released(server, key, 'rolled_back'),
      update_failed: () => j.released(server, key, 'stuck'),
    }
    for (const [why, end] of Object.entries(ways)) {
      await end()
      expect((await j.shown(server)).last_error, 'while it is the newest').toBe(why)
      await j.released(server, key, 'healthy')
      expect(await j.shown(server), `the next one after ${why}`).toEqual(at('ready'))
    }
  })

  it('keeps two servers of two organizations apart', async () => {
    const mine = await j.running()
    const theirs = await j.ordered(otherOrgId)
    expect(await j.shown(mine.server)).toEqual(at('ready'))
    expect(await j.shown(theirs)).toEqual(at('provisioning'))
    await j.released(mine.server, mine.key, 'stuck')
    expect(await j.shown(mine.server)).toEqual(at('error', 'update_failed'))
    expect(await j.shown(theirs)).toEqual(at('provisioning'))
  })

  it('is not moved by a release that was put off, which its host never heard of', async () => {
    const { server, key } = await j.running()
    await j.putOff(server)
    expect(await j.shown(server), 'healthy, then one put off').toEqual(at('ready'))
    await j.released(server, key, 'stuck')
    await j.putOff(server)
    expect(await j.shown(server), 'still stuck, whatever was put off since').toEqual(at('error', 'update_failed'))
    await j.released(server, key, 'healthy')
    expect(await j.shown(server)).toEqual(at('ready'))
  })

  it('is moved by what its host says of a release an older generation gave it, since that release runs there', async () => {
    const { server, key } = await j.running()
    const late = await issueRelease(db, server)
    await retire(db, server)
    expect(await j.shown(server), 'a new generation with no release yet').toEqual(at('ready'))
    expect(await j.report(key, late, 'stuck')).toBe('written')
    expect(await j.shown(server)).toEqual(at('error', 'update_failed'))
  })

  it('is not moved by the late word of a host whose disk was emptied since', async () => {
    const { server, key } = await j.running()
    const late = await issueRelease(db, server)
    await j.handOver(server)
    await j.move(server, 'approve_restore', 'restore_approved')
    await j.move(server, 'reinstall_submitted', 'rebuilding')
    await j.move(server, 'reinstall_verified', 'verifying')
    await j.move(server, 'restored', 'ready_paused')
    await j.move(server, 'resume', 'managed')
    const before = await j.row(server)
    expect(await j.report(key, late, 'stuck')).toBe('refused')
    expect(await j.row(server)).toEqual(before)
  })

  it('writes nothing when a step is said twice', async () => {
    const server = await j.ordered()
    const key = await j.letIn(server)
    const sequence = await issueRelease(db, server)
    await j.report(key, sequence, 'healthy')
    const before = await j.row(server)
    await j.report(key, sequence, 'healthy')
    await j.desire(server, 'running')
    expect(await j.row(server)).toEqual(before)
  })
})

describe('the ways a server does not get there', () => {
  it('reads an order the provider refused as an error, until it is ordered again', async () => {
    const server = await j.order()
    await j.desire(server, 'running')
    await j.settle(await j.reserve(server, 'create'), 'refused')
    expect(await j.shown(server)).toEqual(at('error', 'order_refused', false))
    await j.reserve(server, 'create', 2)
    expect(await j.shown(server)).toEqual(at('requested'))
  })

  it('retires a server cancelled before it was ever ordered, or after every order was refused', async () => {
    const never = await j.order()
    await j.desire(never, 'ended')
    expect(await j.shown(never)).toEqual(at('retired', null, false))
    await j.desire(never, 'ended')
    expect(await j.shown(never)).toEqual(at('retired', null, false))

    const refused = await j.order()
    await j.desire(refused, 'running')
    await j.settle(await j.reserve(refused, 'create'), 'refused')
    await j.desire(refused, 'ended')
    expect(await j.shown(refused)).toEqual(at('retired', null, false))
  })

  it('waits with a server whose order was turned down before it left, and retires it once it is no longer wanted', async () => {
    const server = await j.order()
    await j.desire(server, 'running')
    await j.settle(await j.reserve(server, 'create'), 'turned_down')
    expect(await j.shown(server)).toEqual(at('requested'))
    const again = await j.reserve(server, 'create')
    await j.desire(server, 'ended')
    expect(await j.shown(server)).toEqual(at('requested'))
    await j.settle(again, 'turned_down')
    expect(await j.shown(server)).toEqual(at('retired', null, false))
  })

  it('does not retire a server its provider took after first refusing', async () => {
    const server = await j.order()
    await j.desire(server, 'running')
    await j.settle(await j.reserve(server, 'create'), 'refused')
    await j.settle(await j.reserve(server, 'create', 2), 'accepted')
    await j.desire(server, 'ended')
    expect(await j.shown(server)).toEqual(at('provisioning'))
  })

  it('does not retire a server whose order may still have reached its provider', async () => {
    const server = await j.order()
    await j.desire(server, 'running')
    await j.settle(await j.reserve(server, 'create'), 'unknown')
    await j.desire(server, 'ended')
    expect(await j.shown(server)).toEqual(at('requested'))
  })

  it('leaves a server the journal says nothing of as it was set by hand', async () => {
    const server = await j.order()
    await db.query(`update public.managed_servers set status = 'ready' where id = $1`, [server])
    await j.desire(server, 'running')
    expect(await j.shown(server)).toEqual(at('ready', null, false))
    await j.desire(server, 'ended')
    expect(await j.shown(server), 'no order of ours to end').toEqual(at('ready', null, false))
  })

  it('says nothing of a release’s end once the server is its customer’s', async () => {
    const { server, key } = await j.running()
    await j.released(server, key, 'stuck')
    await j.handOver(server)
    expect(await j.shown(server)).toEqual(at('ready', null, true))
  })

  it('reads a release that did not take on a server that never ran as an error', async () => {
    const server = await j.ordered()
    await j.released(server, await j.letIn(server), 'rolled_back')
    expect(await j.shown(server)).toEqual(at('error', 'update_undone', false))
  })

  it.each([
    ['needs_review_customer_setup', 'setup_failed'],
    ['needs_review_rebuilding', 'rebuild_failed'],
    ['needs_review_verifying', 'restore_failed'],
  ])('reads %s as an error', async (stage, why) => {
    const { server } = await j.running()
    await j.move(server, 'request_handover', 'handover_requested')
    await j.move(server, 'intake_frozen', 'draining')
    await j.move(server, 'drained', 'sealed')
    await j.move(server, 'access_revoked', 'customer_setup')
    if (stage === 'needs_review_customer_setup') {
      await j.move(server, 'setup_failed', stage)
    } else {
      await j.move(server, 'customer_host_verified', 'self_managed')
      await j.move(server, 'approve_restore', 'restore_approved')
      await j.move(server, 'reinstall_submitted', 'rebuilding')
      if (stage === 'needs_review_rebuilding') await j.move(server, 'rebuild_failed', stage)
      else {
        expect(await bootHost(db, server)).toBe('later')
        await j.move(server, 'reinstall_verified', 'verifying')
        await j.move(server, 'restore_failed', stage)
      }
    }
    expect(await j.shown(server)).toMatchObject({ status: 'error', last_error: why })
  })

  it('reads a server restored with no release issued as ready once it is resumed', async () => {
    const server = await j.ordered()
    // what its host said before the wipe says nothing of the system that replaced it
    await j.released(server, await j.letIn(server), 'rolled_back')
    await j.handOver(server)
    await j.move(server, 'approve_restore', 'restore_approved')
    await j.move(server, 'reinstall_submitted', 'rebuilding')
    expect(await bootHost(db, server)).toBe('later')
    await j.move(server, 'reinstall_verified', 'verifying')
    await j.move(server, 'restored', 'ready_paused')
    await j.move(server, 'resume', 'managed')
    expect(await j.shown(server)).toEqual(at('ready', null, false))
  })
})

describe('the picture and the journal', () => {
  it('lets the journal be written when the row cannot be, and draws it at the next word', async () => {
    const server = await j.ordered()
    const key = await j.letIn(server)
    await db.exec(`alter table public.managed_servers add constraint no_ready check (status <> 'ready') not valid`)
    const sequence = await issueRelease(db, server)
    try {
      expect(await j.report(key, sequence, 'healthy')).toBe('written')
    } finally {
      await db.exec(`alter table public.managed_servers drop constraint no_ready`)
    }
    expect(await j.shown(server)).toEqual(at('provisioning'))
    expect((await db.query(`select ended from public.ops_releases where server_id = $1`, [server])).rows).toEqual([{ ended: 'healthy' }])
    await j.desire(server, 'running')
    expect(await j.shown(server)).toEqual(at('ready'))
  })

  it('is drawn for a writer of the future too, whatever it may run itself', async () => {
    const server = await j.order()
    await j.desire(server, 'running')
    await db.exec('grant update on public.ops_desires to service_role')
    try {
      await asServiceRole(db, () => db.query(`update public.ops_desires set desired = 'ended' where server_id = $1`, [server]))
    } finally {
      await db.exec('revoke update on public.ops_desires from service_role')
    }
    expect(await j.shown(server)).toEqual(at('retired', null, false))
  })

  it('is drawn and read by no role of the API or of Rust Ops', async () => {
    const server = await j.order()
    for (const call of [`select public.ops_server_draw('${server}')`, `select * from public.ops_server_picture('${server}')`]) {
      for (const as of [
        () => asAnon(db, () => attempt(db, call)),
        () => asUser(db, user, () => attempt(db, call)),
        () => asServiceRole(db, () => attempt(db, call)),
        () => j.ops(() => attempt(db, call)),
      ]) {
        expect(await as()).toMatchObject({ ok: false, code: PERMISSION_DENIED })
      }
    }
  })

  it('refuses to run before the journal holds what a host says of its server', async () => {
    const early = await freshDatabase({ through: '0052_product_installs.sql' })
    try {
      await expect(early.exec(readMigration(MIGRATION))).rejects.toMatchObject({ code: '55000' })
    } finally {
      await early.close()
    }
  }, 60_000)

  it('draws the rows that stood before the migration, and running it again changes nothing', async () => {
    const early = await freshDatabase({ through: '0056_tenant_safe_links.sql' })
    try {
      const person = await createUser(early, 'early@example.test')
      const e = journalOn(early, await orgOf(early, person))
      const runs = await e.running()
      const ordered = await e.ordered()
      const byHand = await e.order()
      await early.query(`update public.managed_servers set status = 'ready' where id = $1`, [byHand])
      const gone = await e.running()
      await e.desire(gone.server, 'ended')
      await e.settle(await e.reserve(gone.server, 'cancel'), 'accepted')
      expect(await e.shown(runs.server), 'nothing drew it').toEqual(at('requested'))

      await early.exec(readMigration(MIGRATION))
      expect(await e.shown(runs.server)).toEqual(at('ready'))
      expect(await e.shown(ordered)).toEqual(at('provisioning'))
      expect(await e.shown(byHand)).toEqual(at('ready', null, false))
      expect(await e.shown(gone.server)).toEqual(at('retired', null, true))

      const before = await e.row(runs.server)
      await early.exec(readMigration(MIGRATION))
      expect(await e.row(runs.server)).toEqual(before)
    } finally {
      await early.close()
    }
  }, 120_000)
})
