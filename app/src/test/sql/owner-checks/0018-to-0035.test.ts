import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { freshDatabase, readMigration } from '../harness'
import { BEFORE_THE_SENDER, type Verdict, verdictAfter } from './verdict'

describe('the owner’s check after the migrations', () => {
  it('reads true in every column once 0016, 0017 and 0018 have run', async () => {
    const verdict = await verdictAfter()
    expect(Object.values(verdict)).toHaveLength(5)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('names 0017 and 0018 when only 0016 ran', async () => {
    expect(await verdictAfter('0016_broker_core.sql')).toEqual({
      '0016 broker tables': true,
      '0017 no client writes on organizations': false,
      '0017 only the server creates organizations': false,
      '0018 no client writes on the broker': false,
      '0018 clip-era tables closed': false,
    })
  }, 60_000)

  it('names 0018 when it is the one missing', async () => {
    const verdict = await verdictAfter('0017_tenancy_server_writes.sql')
    expect(verdict['0017 only the server creates organizations']).toBe(true)
    expect(verdict['0018 no client writes on the broker']).toBe(false)
    expect(verdict['0018 clip-era tables closed']).toBe(false)
  }, 60_000)

  it('does not need 0015 — the clip-era column — to pass', async () => {
    const verdict = await verdictAfter(undefined, ['0015_posts_options.sql'])
    expect(Object.values(verdict).every(Boolean)).toBe(true)
  }, 60_000)
})

describe('the owner’s check after 0019, run before the deploy that reads it (ADR-102)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0019.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }

  it('reads true in every column once 0019 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(4)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('names 0019 when it has not run, and still reads the runs closed to clients and open to the server', async () => {
    expect(await verdictOf(async () => undefined, '0018_broker_server_writes.sql')).toEqual({
      '0019 progress column': false,
      '0019 progress shape check': false,
      'no client writes the runs': true,
      'the server writes the runs': true,
    })
  }, 60_000)

  it('names a client that may write the runs, and a server that may not', async () => {
    const opened = await verdictOf((db) => db.exec('grant update on public.workflow_runs to authenticated'))
    expect(opened['no client writes the runs']).toBe(false)
    // a table made after Supabase's announced default holds no grant the migration did not write
    const closed = await verdictOf((db) => db.exec('revoke insert on public.workflow_runs from service_role'))
    expect(closed['the server writes the runs']).toBe(false)
  }, 60_000)

  // A migration that adds a column is where a grant on that one column would come from, and the table's own
  // privileges do not show it.
  it('names a client that may write one column of the runs', async () => {
    for (const grant of [
      'grant update (progress) on public.workflow_runs to authenticated',
      'grant insert (status) on public.workflow_runs to anon',
    ]) {
      const opened = await verdictOf((db) => db.exec(grant))
      expect(opened['no client writes the runs'], grant).toBe(false)
    }
  }, 60_000)
})

describe('the owner’s check after 0020, the publishing tables (ADR-108)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0020.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }

  it('reads true in every column once 0020 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(8)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column before 0020', async () => {
    const verdict = await verdictOf(async () => undefined, '0019_run_progress.sql')
    expect(Object.values(verdict)).toHaveLength(8)
    expect(Object.values(verdict).some(Boolean)).toBe(false)
  }, 60_000)

  it('names a client that may read either table, even through one column', async () => {
    for (const grant of [
      'grant select on public.publishing_accounts to authenticated',
      'grant select (name) on public.publishing_accounts to anon',
      'grant select (permalink) on public.publications to authenticated',
      'grant delete on public.publications to anon',
    ]) {
      const opened = await verdictOf((db) => db.exec(grant))
      expect(opened['no client reads or writes either'], grant).toBe(false)
    }
  }, 60_000)

  it('names a server that may not write, and a table left without row-level security', async () => {
    const lessened = await verdictOf((db) => db.exec('revoke delete on public.publications from service_role'))
    expect(lessened['the server reads and writes both']).toBe(false)
    const unguarded = await verdictOf((db) => db.exec('alter table public.publishing_accounts disable row level security'))
    expect(unguarded['row level security on both']).toBe(false)
  }, 60_000)
})

describe('the owner’s check after 0021, a run’s request (ADR-114), run before the deploy that writes it', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0021.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }

  it('reads true in every column once 0021 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(4)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('names 0021 when it has not run, and still reads the runs closed to clients and open to the server', async () => {
    expect(await verdictOf(async () => undefined, '0020_publishing.sql')).toEqual({
      '0021 request column': false,
      '0021 request shape check': false,
      'no client writes the runs': true,
      'the server writes the runs': true,
    })
  }, 60_000)

  it('names a client that may write the new column alone', async () => {
    const opened = await verdictOf((db) => db.exec('grant update (request) on public.workflow_runs to authenticated'))
    expect(opened['no client writes the runs']).toBe(false)
  }, 60_000)
})

describe('the owner’s check after 0032, where the automation watch stopped reading (W-216)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0032.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const TABLE = '0032 the watch keeps its place, guarded'
  const ONE = 'one place, never two'
  const SERVER = 'the server reads and moves it'
  const CLIENTS = 'no client touches it'
  const applied = { [TABLE]: true, [ONE]: true, [SERVER]: true, [CLIENTS]: true }

  it('reads true in every column once 0032 has run, over the database as production has it too', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(applied)
    expect(await verdictOf((db) => db.exec(readMigration('0032_automation_watch.sql')), '0031_covers.sql')).toEqual(applied)
  }, 120_000)

  it('reads false in every column, and fails on nothing, before 0032 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0031_covers.sql')
    expect(verdict).toEqual({ [TABLE]: false, [ONE]: false, [SERVER]: false, [CLIENTS]: false })
  }, 60_000)

  it('names a table without its rows’ guard, a second place, a server that may not move it, and a client that may read it', async () => {
    const unguarded = await verdictOf((db) => db.exec('alter table public.automation_watch disable row level security'))
    expect(unguarded).toEqual({ ...applied, [TABLE]: false })
    const second = await verdictOf((db) => db.exec('alter table public.automation_watch drop constraint automation_watch_one_row'))
    expect(second).toEqual({ ...applied, [ONE]: false })
    const stuck = await verdictOf((db) => db.exec('revoke update on public.automation_watch from service_role'))
    expect(stuck).toEqual({ ...applied, [SERVER]: false })
    const reader = await verdictOf((db) => db.exec('grant select (last_id) on public.automation_watch to authenticated'))
    expect(reader).toEqual({ ...applied, [CLIENTS]: false })
  }, 240_000)
})

describe('the owner’s check after 0033, Rust Ops’ journal (ADR-180, W-223), the one the agent re-runs read-only', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0033.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }

  it('reads true in every column once 0033 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(7)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0033 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0032_automation_watch.sql')
    expect(Object.values(verdict)).toHaveLength(7)
    expect(Object.values(verdict).every((value) => value === false)).toBe(true)
  }, 60_000)

  it('reads true right after 0033 too, with the advance 0040 retires still among the doors', async () => {
    const verdict = await verdictOf(async () => undefined, '0033_ops_journal.sql')
    expect(Object.values(verdict)).toHaveLength(7)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('names the advance while it is there, if the server’s key may call it or it runs as its caller', async () => {
    const opened = await verdictOf((db) => db.exec('grant execute on function public.ops_advance(uuid, bigint) to service_role'), '0033_ops_journal.sql')
    expect(opened['only Rust Ops calls the doors']).toBe(false)
    const invoker = await verdictOf((db) => db.exec('alter function public.ops_advance(uuid, bigint) security invoker'), '0033_ops_journal.sql')
    expect(invoker['0033 doors run as their owner']).toBe(false)
  }, 120_000)

  it('names a door that runs as its caller, or that the server’s key may call', async () => {
    const invoker = await verdictOf((db) => db.exec('alter function public.ops_settle(bigint, bigint, text, text) security invoker'))
    expect(invoker['0033 doors run as their owner']).toBe(false)
    const opened = await verdictOf((db) => db.exec('grant execute on function public.ops_reclaim(bigint, text, integer) to service_role'))
    expect(opened['only Rust Ops calls the doors']).toBe(false)
  }, 120_000)

  it('names a server that may write the journal, and a Rust Ops role that may sign in or reads nothing', async () => {
    const writer = await verdictOf((db) => db.exec('grant update on public.ops_intents to service_role'))
    expect(writer['the server reads the journal and writes nothing']).toBe(false)
    const eraser = await verdictOf((db) => db.exec('grant delete on public.ops_allocations to service_role'))
    expect(eraser['the server reads the journal and writes nothing']).toBe(false)
    const signs = await verdictOf((db) => db.exec('alter role uwu_ops login'))
    expect(signs['Rust Ops’ role, without a sign-in']).toBe(false)
    const blind = await verdictOf((db) => db.exec('drop policy ops_intents_read_by_ops on public.ops_intents'))
    expect(blind['Rust Ops reads every row and writes none directly']).toBe(false)
  }, 240_000)
})

describe('the owner’s check after 0034, the record of grant events (ADR-189)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0034.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }

  it('reads true in every column once 0034 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(7)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0034 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0033_ops_journal.sql')
    expect(Object.values(verdict)).toHaveLength(7)
    expect(Object.values(verdict).every((value) => value === false)).toBe(true)
  }, 60_000)

  it('names a server that may change or erase an event, and a client that may read one', async () => {
    const changer = await verdictOf((db) => db.exec('grant update on public.grant_events to service_role'))
    expect(changer['the server reads and adds, and changes nothing']).toBe(false)
    const eraser = await verdictOf((db) => db.exec('grant delete on public.grant_events to service_role'))
    expect(eraser['the server reads and adds, and changes nothing']).toBe(false)
    const reader = await verdictOf((db) => db.exec('grant select on public.grant_events to authenticated'))
    expect(reader['no client touches the events']).toBe(false)
  }, 180_000)

  it('names a guard of the record that is missing', async () => {
    const twice = await verdictOf((db) => db.exec('drop index public.grant_events_one_grant'))
    expect(twice['a key recorded once, a grant granted once']).toBe(false)
    const paid = await verdictOf((db) => db.exec('alter table public.grant_events drop constraint grant_events_known_source'))
    expect(paid['grants from the test source only']).toBe(false)
    const cascade = await verdictOf((db) =>
      db.exec(`alter table public.grant_events drop constraint grant_events_org_id_fkey;
        alter table public.grant_events add constraint grant_events_org_id_fkey foreign key (org_id) references public.organizations (id) on delete cascade`),
    )
    expect(cascade['an organization with events is kept']).toBe(false)
    const slow = await verdictOf((db) => db.exec('drop index public.idx_grant_events_grant'))
    expect(slow['the reads have their indexes']).toBe(false)
  }, 240_000)
})

describe('the owner’s check after 0035, the hosting door’s receipts (ADR-190)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0035.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through = BEFORE_THE_SENDER): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const DOOR = 'public.ops_dispatch_once(uuid, bigint, text, integer)'

  it('reads true in every column once 0035 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(7)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0035 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0034_grant_events.sql')
    expect(Object.values(verdict)).toHaveLength(7)
    expect(Object.values(verdict).every((value) => value === false)).toBe(true)
  }, 60_000)

  it('names a door that runs as its caller, or that Rust Ops’ key or a person may call', async () => {
    const invoker = await verdictOf((db) => db.exec(`alter function ${DOOR} security invoker`))
    expect(invoker['the door runs as its owner']).toBe(false)
    const ops = await verdictOf((db) => db.exec(`grant execute on function ${DOOR} to uwu_ops`))
    expect(ops['only the server calls the door']).toBe(false)
    const person = await verdictOf((db) => db.exec(`grant execute on function ${DOOR} to authenticated`))
    expect(person['only the server calls the door']).toBe(false)
  }, 180_000)

  it('names a server that may add a receipt by hand, and a client or Rust Ops that may read one', async () => {
    const forger = await verdictOf((db) => db.exec('grant insert on public.ops_dispatches to service_role'))
    expect(forger['the server reads the receipts, adds them only by the door']).toBe(false)
    const reader = await verdictOf((db) => db.exec('grant select on public.ops_dispatches to authenticated'))
    expect(reader['no client and no Rust Ops key touches the receipts']).toBe(false)
    const ops = await verdictOf((db) => db.exec('grant select on public.ops_dispatches to uwu_ops'))
    expect(ops['no client and no Rust Ops key touches the receipts']).toBe(false)
  }, 180_000)

  it('names a guard of the receipts that is missing', async () => {
    const cascade = await verdictOf((db) =>
      db.exec(`alter table public.ops_dispatches drop constraint ops_dispatches_intent;
        alter table public.ops_dispatches add constraint ops_dispatches_intent foreign key (intent_id, org_id)
          references public.ops_intents (id, org_id) on delete cascade`),
    )
    expect(cascade['a receipt is kept with its intent and its organization']).toBe(false)
    const slow = await verdictOf((db) => db.exec('drop index public.idx_ops_dispatches_org'))
    expect(slow['one receipt per intent, found by its organization too']).toBe(false)
  }, 120_000)
})
