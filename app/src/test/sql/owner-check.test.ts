import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { createUser, freshDatabase, migrationFiles, readMigration } from './harness'

/**
 * The query the owner runs after pasting the migrations (`supabase/checks/after-0018.sql`)
 * has to say `true` only when they applied — and say `false` on the column that names
 * the one that did not. A check that cannot fail is not a check.
 */

const MIGRATIONS = new URL('../../../../supabase/migrations/', import.meta.url)
const CHECK = readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0018.sql', import.meta.url)), 'utf8')

type Verdict = Record<string, boolean>

async function verdictAfter(through?: string, skip: readonly string[] = []): Promise<Verdict> {
  const db = await freshDatabase({ through: skip.length ? '0014_roles_enforced.sql' : through })
  if (skip.length) {
    for (const name of migrationFiles().filter((file) => Number(file.slice(0, 4)) > 14 && !skip.includes(file))) {
      await db.exec(readFileSync(fileURLToPath(new URL(name, MIGRATIONS)), 'utf8'))
    }
  }
  const { rows } = await db.query<Verdict>(CHECK)
  await db.close()
  return rows[0] ?? {}
}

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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0019.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0020.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0021.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0032.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0033.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0034.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0035.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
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

describe('the owner’s check after 0036, what the product wants of each server (ADR-191)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0036.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const DOOR = 'public.ops_desire(uuid, uuid, bigint, text)'

  it('reads true in every column once 0036 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(7)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0036 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0035_ops_dispatches.sql')
    expect(Object.values(verdict)).toHaveLength(7)
    expect(Object.values(verdict).every((value) => value === false)).toBe(true)
  }, 60_000)

  it('names a door that runs as its caller, or that a key may call', async () => {
    const invoker = await verdictOf((db) => db.exec(`alter function ${DOOR} security invoker`))
    expect(invoker['the door runs as its owner']).toBe(false)
    const server = await verdictOf((db) => db.exec(`grant execute on function ${DOOR} to service_role`))
    expect(server['only the owner calls the door, by hand']).toBe(false)
    const ops = await verdictOf((db) => db.exec(`grant execute on function ${DOOR} to uwu_ops`))
    expect(ops['only the owner calls the door, by hand']).toBe(false)
  }, 180_000)

  it('names a server or a Rust Ops that may write a desired state by hand, a Rust Ops that reads none, and a client that reads one', async () => {
    const server = await verdictOf((db) => db.exec('grant update on public.ops_desires to service_role'))
    expect(server['the server reads the desired states and writes none']).toBe(false)
    const ops = await verdictOf((db) => db.exec('grant insert on public.ops_desires to uwu_ops'))
    expect(ops['Rust Ops reads every desired state and writes none']).toBe(false)
    const blind = await verdictOf((db) => db.exec('drop policy ops_desires_read_by_ops on public.ops_desires'))
    expect(blind['Rust Ops reads every desired state and writes none']).toBe(false)
    const reader = await verdictOf((db) => db.exec('grant select on public.ops_desires to authenticated'))
    expect(reader['no client touches the desired states']).toBe(false)
  }, 240_000)

  it('names a desired state that may outlive its server’s allocation', async () => {
    const cascade = await verdictOf((db) =>
      db.exec(`alter table public.ops_desires drop constraint ops_desires_allocation;
        alter table public.ops_desires add constraint ops_desires_allocation foreign key (server_id, org_id)
          references public.ops_allocations (server_id, org_id) on delete cascade`),
    )
    expect(cascade['a desired state is kept with its server\'s allocation']).toBe(false)
  }, 60_000)
})

describe('the owner’s check after 0037, a new organization made once for each request (ADR-194)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0037.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const DOOR = 'public.provision_org(text, text, uuid, uuid)'

  it('reads true in every column once 0037 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(4)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0037 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0036_ops_desires.sql')
    expect(Object.values(verdict)).toHaveLength(4)
    expect(Object.values(verdict).every((value) => value === false)).toBe(true)
  }, 60_000)

  it('names a key that is one for everyone rather than one per person, or that is not unique', async () => {
    const shared = await verdictOf((db) =>
      db.exec(`drop index public.organizations_request_once;
        create unique index organizations_request_once on public.organizations (request_key) where request_key is not null`),
    )
    expect(shared["one organization for each person's request key"]).toBe(false)
    const plain = await verdictOf((db) =>
      db.exec(`drop index public.organizations_request_once;
        create index organizations_request_once on public.organizations (created_by, request_key) where request_key is not null`),
    )
    expect(plain["one organization for each person's request key"]).toBe(false)
  }, 120_000)

  it('names a door that runs as its caller, that a person may call, or that the server may not', async () => {
    const invoker = await verdictOf((db) => db.exec(`alter function ${DOOR} security invoker`))
    expect(invoker['the keyed door runs as its owner']).toBe(false)
    const person = await verdictOf((db) => db.exec(`grant execute on function ${DOOR} to authenticated`))
    expect(person['only the server calls the keyed door']).toBe(false)
    const server = await verdictOf((db) => db.exec(`revoke execute on function ${DOOR} from service_role`))
    expect(server['only the server calls the keyed door']).toBe(false)
  }, 180_000)
})

describe('the owner’s check after 0038, an account erased as the data-deletion page promises (PRD-61)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0038.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const PLAN = 'public.erasure_plan(uuid)'
  const ERASE = 'public.erase_account(uuid, uuid[])'
  const GUARD = "0038 owners leave one at a time, and go with their organization"
  const PROFILE = 'a profile forgets an organization that is erased'
  const HELD = 'an organization keeping records kept for good is held'
  const PROFILE_STAYS = "the account's profile goes with the account"
  const SAYS_WHAT = 'the plan says what each organization holds'
  /** The plan as it was before the consents to export from Google were counted (W-310). */
  const UNCOUNTED = `drop function ${PLAN};
    create function public.erasure_plan(p_account uuid)
    returns table (org_id uuid, name text, fate text, publishing int, engines int, clip_files int, servers int)
    language plpgsql stable security definer set search_path = '' as $$ begin return; end $$`
  /** The plan as this migration's first draft wrote it, before it answered with the names and the counts. */
  const DRAFT = `drop function ${PLAN};
    create function public.erasure_plan(p_account uuid) returns table (org_id uuid, fate text)
    language plpgsql stable security definer set search_path = '' as $$ begin return; end $$`

  it('reads true in every column once 0038 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(7)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0038 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0037_org_request_key.sql')
    expect(Object.values(verdict)).toHaveLength(7)
    expect(Object.values(verdict).every((value) => value === false)).toBe(true)
  }, 60_000)

  it('names a guard that counts without the organization’s lock, and a profile that still refuses or still needs one', async () => {
    const unlocked = await verdictOf((db) =>
      db.exec(`create or replace function public.guard_last_owner() returns trigger language plpgsql security definer
        set search_path = '' as $$ begin if not found then return old; end if; return coalesce(new, old); end $$`),
    )
    expect(unlocked[GUARD]).toBe(false)
    const refusing = await verdictOf((db) =>
      db.exec(`alter table public.profiles drop constraint profiles_org_fk,
        add constraint profiles_org_fk foreign key (org_id) references public.organizations (id) on delete restrict`),
    )
    expect(refusing[PROFILE]).toBe(false)
    const pinned = await verdictOf((db) => db.exec('alter table public.profiles alter column org_id set not null'))
    expect(pinned[PROFILE]).toBe(false)
  }, 180_000)

  it('names an earlier draft: a plan that holds nothing and says nothing of what goes with each, or not of the consents to export, and an erasure that deletes the profile itself', async () => {
    const holdsNothing = await verdictOf((db) => db.exec(DRAFT))
    expect(holdsNothing[HELD]).toBe(false)
    expect(holdsNothing[SAYS_WHAT]).toBe(false)
    const uncounted = await verdictOf((db) => db.exec(UNCOUNTED))
    expect(uncounted[SAYS_WHAT]).toBe(false)
    const deletesProfile = await verdictOf((db) =>
      db.exec(`create or replace function public.erase_account(p_account uuid, p_erase uuid[]) returns jsonb
        language plpgsql security definer set search_path = '' as $$
        begin delete from public.profiles p where p.user_id = p_account; return '{}'::jsonb; end $$`),
    )
    expect(deletesProfile[PROFILE_STAYS]).toBe(false)
  }, 120_000)

  it('reads true in every column once 0038 has run over its own earlier drafts', async () => {
    for (const draft of [DRAFT, UNCOUNTED]) {
      const verdict = await verdictOf(async (db) => {
        await db.exec(draft)
        await db.exec(readMigration('0038_account_erasure.sql'))
      }, '0038_account_erasure.sql')
      expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
    }
  }, 120_000)

  it('names a door that runs as its caller, that a person may call, or that the server may not', async () => {
    const invoker = await verdictOf((db) => db.exec(`alter function ${ERASE} security invoker`))
    expect(invoker["the erasure's two doors run as their owner"]).toBe(false)
    const person = await verdictOf((db) => db.exec(`grant execute on function ${PLAN} to authenticated`))
    expect(person["only the server calls the erasure's doors"]).toBe(false)
    const server = await verdictOf((db) => db.exec(`revoke execute on function ${ERASE} from service_role`))
    expect(server["only the server calls the erasure's doors"]).toBe(false)
  }, 180_000)
})

describe('the owner’s check after 0039, who holds each server Rust Ops manages (ADR-182, W-220)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0039.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const DOOR = 'public.ops_move(uuid, bigint, text, text)'

  it('reads true in every column once 0039 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(11)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0039 has run, and before the journal itself', async () => {
    for (const through of ['0038_account_erasure.sql', '0032_automation_watch.sql']) {
      const verdict = await verdictOf(async () => undefined, through)
      expect(Object.values(verdict), through).toHaveLength(11)
      expect(Object.values(verdict).every((value) => value === false), through).toBe(true)
    }
  }, 120_000)

  it('reads true right after 0039 too, with its advance that takes a revision', async () => {
    const verdict = await verdictOf(async () => undefined, '0039_ops_authority.sql')
    expect(Object.values(verdict)).toHaveLength(11)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('names a stage outside the diagram, an authority that may move back, and an advance that leaves the revision', async () => {
    const anyStage = await verdictOf((db) => db.exec('alter table public.ops_allocations drop constraint ops_allocations_stage'))
    expect(anyStage["a stage is one of the diagram's fourteen"]).toBe(false)
    const oneMore = await verdictOf((db) =>
      db.exec(`alter table public.ops_allocations drop constraint ops_allocations_stage,
        add constraint ops_allocations_stage check (stage in (
          'managed', 'handover_requested', 'draining', 'sealed', 'customer_setup', 'self_managed', 'restore_approved',
          'rebuilding', 'verifying', 'ready_paused', 'needs_review_draining', 'needs_review_customer_setup',
          'needs_review_rebuilding', 'needs_review_verifying', 'teleported'))`),
    )
    expect(oneMore["a stage is one of the diagram's fourteen"]).toBe(false)
    const backwards = await verdictOf((db) => db.exec('alter table public.ops_allocations disable trigger trg_ops_authority_moves_forward'))
    expect(backwards['the authority only moves forward']).toBe(false)
    const silent = await verdictOf((db) =>
      db.exec(`create or replace function public.ops_advance(p_server uuid, p_seen bigint) returns bigint
        language sql security definer set search_path = '' as $$
          update public.ops_allocations a set generation = a.generation + 1
           where a.server_id = p_server and a.generation = p_seen returning a.generation; $$`),
    )
    expect(silent['an advance outside the diagram takes a revision, or is gone']).toBe(false)
  }, 240_000)

  it('names a door that runs as its caller, that the server may call, or that Rust Ops may not', async () => {
    const invoker = await verdictOf((db) => db.exec(`alter function ${DOOR} security invoker`))
    expect(invoker['the door runs as its owner']).toBe(false)
    const server = await verdictOf((db) => db.exec(`grant execute on function ${DOOR} to service_role`))
    expect(server['only Rust Ops calls the door']).toBe(false)
    const ops = await verdictOf((db) => db.exec(`revoke execute on function ${DOOR} from uwu_ops`))
    expect(ops['only Rust Ops calls the door']).toBe(false)
  }, 180_000)

  it('names a server or a Rust Ops that may write a move by hand, a Rust Ops that reads none, and a client that reads one', async () => {
    const server = await verdictOf((db) => db.exec('grant update on public.ops_authority_moves to service_role'))
    expect(server['the server reads the moves and writes none']).toBe(false)
    const ops = await verdictOf((db) => db.exec('grant insert on public.ops_authority_moves to uwu_ops'))
    expect(ops['Rust Ops reads every move and writes none']).toBe(false)
    const blind = await verdictOf((db) => db.exec('drop policy ops_authority_moves_read_by_ops on public.ops_authority_moves'))
    expect(blind['Rust Ops reads every move and writes none']).toBe(false)
    const reader = await verdictOf((db) => db.exec('grant select on public.ops_authority_moves to authenticated'))
    expect(reader['no client touches the moves or the diagram']).toBe(false)
    const diagram = await verdictOf((db) => db.exec('grant execute on function public.ops_authority_edges() to anon'))
    expect(diagram['no client touches the moves or the diagram']).toBe(false)
  }, 300_000)

  it('names a move that may outlive its server’s allocation', async () => {
    const cascade = await verdictOf((db) =>
      db.exec(`alter table public.ops_authority_moves drop constraint ops_authority_moves_allocation;
        alter table public.ops_authority_moves add constraint ops_authority_moves_allocation foreign key (server_id, org_id)
          references public.ops_allocations (server_id, org_id) on delete cascade`),
    )
    expect(cascade["a move is kept with its server's allocation"]).toBe(false)
  }, 60_000)
})

describe('the owner’s check after 0040, every move of who holds a server along the diagram (W-256)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0040.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const NO_DOOR_OUTSIDE = '0040 no door grows a generation outside the diagram'
  const ALONG = 'every move of who holds a server follows the diagram'

  it('reads true in every column once 0040 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(2)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0040 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0039_ops_authority.sql')
    expect(Object.values(verdict)).toHaveLength(2)
    expect(Object.values(verdict).every((value) => value === false)).toBe(true)
  }, 60_000)

  it('names an advance put back, a door gone, and a trigger that no longer holds the diagram or no longer runs', async () => {
    const advance = await verdictOf((db) =>
      db.exec(`create function public.ops_advance(p_server uuid, p_seen bigint) returns bigint
        language sql security definer set search_path = '' as $$ select p_seen $$`),
    )
    expect(advance[NO_DOOR_OUTSIDE]).toBe(false)
    const doorless = await verdictOf((db) => db.exec('drop function public.ops_move(uuid, bigint, text, text)'))
    expect(doorless[NO_DOOR_OUTSIDE]).toBe(false)
    const loose = await verdictOf((db) =>
      db.exec(`create or replace function public.ops_authority_moves_forward() returns trigger
        language plpgsql set search_path = '' as $$
        begin
          if new.revision < old.revision then raise exception 'back' using errcode = 'check_violation'; end if;
          return new;
        end $$`),
    )
    expect(loose[ALONG]).toBe(false)
    const off = await verdictOf((db) => db.exec('alter table public.ops_allocations disable trigger trg_ops_authority_moves_forward'))
    expect(off[ALONG]).toBe(false)
  }, 240_000)
})

describe('the owner’s check after 0041, a server sealed only once its commands have settled (W-257)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0041.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const COUNTED = '0041 the door counts a server\'s open commands before a seal'
  const EVERY_HAND = 'every hand on a server meets the same count'
  const READ_BY = 'only the door and the trigger read the count'

  it('reads true in every column once 0041 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(3)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads true right after 0041 too, with the move in the door’s own words', async () => {
    const verdict = await verdictOf(async () => undefined, '0041_ops_authority_settled.sql')
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0041 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0040_ops_authority_diagram.sql')
    expect(Object.values(verdict)).toHaveLength(3)
    expect(Object.values(verdict).every((value) => value === false)).toBe(true)
  }, 60_000)

  it('names a door or a trigger that no longer counts, a trigger that no longer runs, and a count others may read', async () => {
    const door = await verdictOf((db) =>
      db.exec(`create or replace function public.ops_move(p_server uuid, p_seen bigint, p_event text, p_to text) returns text
        language sql security definer set search_path = '' as $$ select 'moved'::text $$`),
    )
    expect(door[COUNTED]).toBe(false)
    const loose = await verdictOf((db) =>
      db.exec(`create or replace function public.ops_authority_moves_forward() returns trigger
        language plpgsql set search_path = '' as $$
        begin
          if new.revision < old.revision then raise exception 'back' using errcode = 'check_violation'; end if;
          return new;
        end $$`),
    )
    expect(loose[EVERY_HAND]).toBe(false)
    const off = await verdictOf((db) => db.exec('alter table public.ops_allocations disable trigger trg_ops_authority_moves_forward'))
    expect(off[EVERY_HAND]).toBe(false)
    for (const role of ['service_role', 'uwu_ops', 'authenticated']) {
      const read = await verdictOf((db) => db.exec(`grant execute on function public.ops_authority_held(uuid, text) to ${role}`))
      expect(read[READ_BY], role).toBe(false)
    }
  }, 300_000)
})

describe('the owner’s check after 0042, a server handed over on the facts the product reports (ADR-198)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0042.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const DOOR = 'public.ops_report(uuid, uuid, bigint, text, integer, text)'
  const READ = 'public.ops_authority_unreported(uuid, bigint, text, text)'
  const BEFORE_A_MOVE = '0042 the door reads the product\'s report before a move'
  const EVERY_HAND = 'every hand on a server meets the same report'
  const SHAPE = 'a report carries a drain\'s count and export, and no NULL'
  const NOT_THEIRS = 'no client and no Rust Ops calls the product\'s door'
  const READ_BY = 'only the door and the trigger read what a move stands on'

  it('reads true in every column once 0042 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(11)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads true right after 0042 too, with the move in the door’s own words', async () => {
    const verdict = await verdictOf(async () => undefined, '0042_ops_reports.sql')
    expect(verdict[BEFORE_A_MOVE]).toBe(true)
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0042 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0041_ops_authority_settled.sql')
    expect(Object.values(verdict)).toHaveLength(11)
    expect(Object.values(verdict).every((value) => value === false)).toBe(true)
  }, 60_000)

  it('names a door or a trigger that no longer reads the report, and a trigger that no longer runs', async () => {
    const door = await verdictOf((db) =>
      db.exec(`create or replace function public.ops_move(p_server uuid, p_seen bigint, p_event text, p_to text) returns text
        language sql security definer set search_path = '' as $$ select public.ops_authority_held(p_server, p_to) $$`),
    )
    expect(door[BEFORE_A_MOVE]).toBe(false)
    const loose = await verdictOf((db) =>
      db.exec(`create or replace function public.ops_authority_moves_forward() returns trigger
        language plpgsql set search_path = '' as $$
        begin
          if public.ops_authority_held(old.server_id, new.stage) is not null then
            raise exception 'held' using errcode = 'check_violation';
          end if;
          return new;
        end $$`),
    )
    expect(loose[EVERY_HAND]).toBe(false)
    const off = await verdictOf((db) => db.exec('alter table public.ops_allocations disable trigger trg_ops_authority_moves_forward'))
    expect(off[EVERY_HAND]).toBe(false)
  }, 180_000)

  it('names a report whose shape a NULL slips past, as a CHECK passes on NULL', async () => {
    const slips = await verdictOf((db) =>
      db.exec(`alter table public.ops_reports drop constraint ops_reports_shape;
        alter table public.ops_reports add constraint ops_reports_shape check (
          (fact = 'intake_frozen' and unknown_effects is null and export is null)
          or (fact = 'drained' and unknown_effects >= 0 and export in ('verified', 'waived', 'missing')))`),
    )
    expect(slips[SHAPE]).toBe(false)
    const none = await verdictOf((db) => db.exec('alter table public.ops_reports drop constraint ops_reports_shape'))
    expect(none[SHAPE]).toBe(false)
  }, 120_000)

  it('names a door that runs as its caller, or that a key may call', async () => {
    const invoker = await verdictOf((db) => db.exec(`alter function ${DOOR} security invoker`))
    expect(invoker["the product's door runs as its owner"]).toBe(false)
    for (const role of ['uwu_ops', 'authenticated', 'anon']) {
      const caller = await verdictOf((db) => db.exec(`grant execute on function ${DOOR} to ${role}`))
      expect(caller[NOT_THEIRS], role).toBe(false)
    }
  }, 240_000)

  it('names a server or a Rust Ops that may write a report by hand, a Rust Ops that reads none, and a client that reads one', async () => {
    const server = await verdictOf((db) => db.exec('grant update on public.ops_reports to service_role'))
    expect(server['the server reads the reports and writes none']).toBe(false)
    const ops = await verdictOf((db) => db.exec('grant insert on public.ops_reports to uwu_ops'))
    expect(ops['Rust Ops reads every report and writes none']).toBe(false)
    const blind = await verdictOf((db) => db.exec('drop policy ops_reports_read_by_ops on public.ops_reports'))
    expect(blind['Rust Ops reads every report and writes none']).toBe(false)
    const reader = await verdictOf((db) => db.exec('grant select on public.ops_reports to authenticated'))
    expect(reader['no client touches the reports']).toBe(false)
    const unguarded = await verdictOf((db) => db.exec('alter table public.ops_reports disable row level security'))
    expect(unguarded['0042 every report kept, with row-level security']).toBe(false)
  }, 300_000)

  it('names what a move stands on read by others, and a report that may outlive its server’s allocation', async () => {
    for (const role of ['service_role', 'uwu_ops']) {
      const read = await verdictOf((db) => db.exec(`grant execute on function ${READ} to ${role}`))
      expect(read[READ_BY], role).toBe(false)
    }
    const cascade = await verdictOf((db) =>
      db.exec(`alter table public.ops_reports drop constraint ops_reports_allocation;
        alter table public.ops_reports add constraint ops_reports_allocation foreign key (server_id, org_id)
          references public.ops_allocations (server_id, org_id) on delete cascade`),
    )
    expect(cascade["a report is kept with its server's allocation"]).toBe(false)
  }, 180_000)
})

describe('the owner’s check after 0043, every start of work on a server under a lease (ADR-199)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0043.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const OPEN = 'public.ops_start_open(uuid, uuid, uuid, text)'
  const CLOSE = 'public.ops_start_close(uuid, uuid, text)'
  const REPORT = 'public.ops_report(uuid, uuid, bigint, text, integer, text)'
  const WAITS = '0043 a freeze waits for the starts on their way'
  const SHARED = 'a start is allowed under the server\'s own lock'
  const AS_OWNER = 'both doors run as their owner'
  const SERVER_CALLS = 'only the server calls the two doors'
  const NOT_THEIRS = 'no client and no Rust Ops reports'
  const READS = 'the server reads the starts and writes none'
  const UNTOUCHED = 'neither a client nor Rust Ops touches the starts'
  const HELD_BY_ALLOCATION = 'a start holds its server\'s allocation'

  it('reads true in every column once 0043 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.values(verdict)).toHaveLength(9)
    expect(verdict).toEqual(Object.fromEntries(Object.keys(verdict).map((column) => [column, true])))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0043 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0042_ops_reports.sql')
    expect(Object.values(verdict)).toHaveLength(9)
    expect(Object.values(verdict).every((value) => value === false)).toBe(true)
  }, 60_000)

  it('names 0042’s report put back over 0043’s, and a door that reads the stage without the lock', async () => {
    const back = await verdictOf((db) => db.exec(readMigration('0042_ops_reports.sql')))
    expect(back[WAITS]).toBe(false)
    const loose = await verdictOf(async (db) => {
      const { rows } = await db.query<{ def: string }>(`select pg_get_functiondef('${OPEN}'::regprocedure) as def`)
      const def = rows[0]?.def ?? ''
      const unlocked = def.replace(/\s+for share;/, ';')
      expect(unlocked).not.toBe(def)
      await db.exec(unlocked)
    })
    expect(loose[SHARED]).toBe(false)
  }, 120_000)

  it('names a door that runs as its caller, one a wrong key may call, and one the server may not', async () => {
    for (const door of [OPEN, CLOSE]) {
      const invoker = await verdictOf((db) => db.exec(`alter function ${door} security invoker`))
      expect(invoker[AS_OWNER], door).toBe(false)
      const closed = await verdictOf((db) => db.exec(`revoke execute on function ${door} from service_role`))
      expect(closed[SERVER_CALLS], door).toBe(false)
      for (const role of ['uwu_ops', 'authenticated', 'anon']) {
        const caller = await verdictOf((db) => db.exec(`grant execute on function ${door} to ${role}`))
        expect(caller[SERVER_CALLS], `${door} ${role}`).toBe(false)
      }
    }
    const reports = await verdictOf((db) => db.exec(`grant execute on function ${REPORT} to uwu_ops`))
    expect(reports[NOT_THEIRS]).toBe(false)
  }, 600_000)

  it('names a server that may write a start by hand, a stranger that reads one, and a table no longer guarded', async () => {
    const server = await verdictOf((db) => db.exec('grant delete on public.ops_starts to service_role'))
    expect(server[READS]).toBe(false)
    for (const role of ['uwu_ops', 'authenticated']) {
      const reader = await verdictOf((db) => db.exec(`grant select on public.ops_starts to ${role}`))
      expect(reader[UNTOUCHED], role).toBe(false)
    }
    const unguarded = await verdictOf((db) => db.exec('alter table public.ops_starts disable row level security'))
    expect(unguarded['0043 the starts on their way, with row-level security']).toBe(false)
    const cascade = await verdictOf((db) =>
      db.exec(`alter table public.ops_starts drop constraint ops_starts_allocation;
        alter table public.ops_starts add constraint ops_starts_allocation foreign key (server_id, org_id)
          references public.ops_allocations (server_id, org_id) on delete cascade`),
    )
    expect(cascade[HELD_BY_ALLOCATION]).toBe(false)
  }, 300_000)
})

describe('the owner’s check after 0044, the product reporting its own part of a handover (ADR-199)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0044.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const REPORT = 'public.ops_report(uuid, uuid, bigint, text, integer, text)'
  const COUNTS = '0044 a drain counts every start not settled'
  const WAITS = 'a freeze still waits for the starts on their way'
  const SERVER = 'the server reports the product\'s part'
  const AS_OWNER = 'the door still runs as its owner'

  it('reads true in every column once 0044 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual({ [COUNTS]: true, [WAITS]: true, [SERVER]: true, [AS_OWNER]: true })
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0044 has run', async () => {
    const none = { [COUNTS]: false, [WAITS]: false, [SERVER]: false, [AS_OWNER]: false }
    expect(await verdictOf(async () => undefined, '0043_ops_starts.sql')).toEqual(none)
    expect(await verdictOf(async () => undefined, '0041_ops_authority_settled.sql')).toEqual(none)
  }, 120_000)

  it('names 0043’s report put back over 0044’s, a server that may not report, and a door that runs as its caller', async () => {
    const back = await verdictOf((db) => db.exec(readMigration('0043_ops_starts.sql')))
    expect(back).toEqual({ [COUNTS]: false, [WAITS]: false, [SERVER]: false, [AS_OWNER]: false })
    const shut = await verdictOf((db) => db.exec(`revoke execute on function ${REPORT} from service_role`))
    expect(shut).toMatchObject({ [COUNTS]: true, [SERVER]: false })
    const invoker = await verdictOf((db) => db.exec(`alter function ${REPORT} security invoker`))
    expect(invoker).toMatchObject({ [COUNTS]: true, [AS_OWNER]: false })
    const hurried = await verdictOf(async (db) => {
      const { rows } = await db.query<{ def: string }>(`select pg_get_functiondef('${REPORT}'::regprocedure) as def`)
      const def = rows[0]?.def ?? ''
      const without = def.replace(' and s.expires_at > now()', '')
      expect(without).not.toBe(def)
      await db.exec(without)
    })
    expect(hurried).toMatchObject({ [COUNTS]: true, [WAITS]: false })
  }, 240_000)
})

describe('the owner’s check after 0045, a person’s word ending the review of a drain (ADR-201)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0045.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const REVIEW = 'public.ops_review(uuid, uuid, bigint, uuid, uuid[])'
  const ENDS = '0045 a person ends a drain\'s review, letting go of posts only'
  const AGAIN = 'a reviewed server drains again on that word alone'
  const WHO = 'a review keeps who said it'
  const SERVER = 'the server alone says it'
  const AS_OWNER = 'the review runs as its owner'

  it('reads true in every column once 0045 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual({ [ENDS]: true, [AGAIN]: true, [WHO]: true, [SERVER]: true, [AS_OWNER]: true })
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0045 has run', async () => {
    const none = { [ENDS]: false, [AGAIN]: false, [WHO]: false, [SERVER]: false, [AS_OWNER]: false }
    expect(await verdictOf(async () => undefined, '0044_ops_product_reports.sql')).toEqual(none)
    expect(await verdictOf(async () => undefined, '0041_ops_authority_settled.sql')).toEqual(none)
  }, 120_000)

  it('names a door that lets go of runs too, 0042’s answer put back, a review of nobody’s, and a door open to a caller', async () => {
    const wide = await verdictOf(async (db) => {
      const { rows } = await db.query<{ def: string }>(`select pg_get_functiondef('${REVIEW}'::regprocedure) as def`)
      const def = rows[0]?.def ?? ''
      const without = def.replace(` and s.kind = 'publication'`, '')
      expect(without).not.toBe(def)
      await db.exec(without)
    })
    expect(wide).toMatchObject({ [ENDS]: false, [AGAIN]: true })
    const back = await verdictOf((db) => db.exec(`create or replace function public.ops_authority_unreported(p_server uuid, p_revision bigint, p_from text, p_to text)
      returns text language sql stable set search_path = '' as $$ select null::text $$`))
    expect(back).toMatchObject({ [ENDS]: true, [AGAIN]: false })
    const nobody = await verdictOf((db) => db.exec('alter table public.ops_reports drop constraint ops_reports_shape'))
    expect(nobody).toMatchObject({ [ENDS]: true, [WHO]: false })
    const open = await verdictOf((db) => db.exec(`grant execute on function ${REVIEW} to authenticated`))
    expect(open).toMatchObject({ [ENDS]: true, [SERVER]: false })
    const invoker = await verdictOf((db) => db.exec(`alter function ${REVIEW} security invoker`))
    expect(invoker).toMatchObject({ [ENDS]: true, [AS_OWNER]: false })
  }, 240_000)
})

describe('the owner’s check after 0046, an engine’s sealed key for the server alone (ADR-204), run after the deploy', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0046.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const CLOSED = '0046 no client reads an engine\'s connection'
  const SEALED = 'no client reads a sealed column of any table'
  const SERVER = 'the server reads and writes the connections'
  const RLS = 'row level security is still on'
  const applied = { [CLOSED]: true, [SEALED]: true, [SERVER]: true, [RLS]: true }

  it('reads true in every column once 0046 has run, and again when it runs twice', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(applied)
    expect(await verdictOf((db) => db.exec(readMigration('0046_engine_keys_server_only.sql')))).toEqual(applied)
  }, 120_000)

  it('names the hole before 0046 has run, and closes it over the database as production has it, with none of 0033 to 0045', async () => {
    const PRODUCTION = '0031_covers.sql'
    expect(await verdictOf(async () => undefined, PRODUCTION)).toEqual({ ...applied, [CLOSED]: false, [SEALED]: false })
    expect(await verdictOf((db) => db.exec(readMigration('0046_engine_keys_server_only.sql')), PRODUCTION)).toEqual(applied)
  }, 120_000)

  it('names one column given back, a policy left behind, a server that may not write, and a table left without its rows’ guard', async () => {
    const address = await verdictOf((db) => db.exec('grant select (base_url) on public.engine_connections to authenticated'))
    expect(address).toEqual({ ...applied, [CLOSED]: false })
    const key = await verdictOf((db) => db.exec('grant select (api_key_ciphertext) on public.engine_connections to anon'))
    expect(key).toEqual({ ...applied, [CLOSED]: false, [SEALED]: false })
    const elsewhere = await verdictOf((db) => db.exec('grant select (refresh_ciphertext) on public.publishing_accounts to authenticated'))
    expect(elsewhere).toEqual({ ...applied, [SEALED]: false })
    const policy = await verdictOf((db) => db.exec('create policy engine_connections_read on public.engine_connections for select using (public.is_org_member(org_id))'))
    expect(policy).toEqual({ ...applied, [CLOSED]: false })
    const lessened = await verdictOf((db) => db.exec('revoke update on public.engine_connections from service_role'))
    expect(lessened).toEqual({ ...applied, [SERVER]: false })
    const unguarded = await verdictOf((db) => db.exec('alter table public.engine_connections disable row level security'))
    expect(unguarded).toEqual({ ...applied, [RLS]: false })
  }, 240_000)

  it('is undone by the two statements its header names', async () => {
    const undo = readMigration('0046_engine_keys_server_only.sql').match(/^-- Undo:\n((?:--   .*\n)+)/m)?.[1]?.replace(/^--   /gm, '') ?? ''
    expect(undo).toContain('create policy engine_connections_read')
    expect(await verdictOf((db) => db.exec(undo))).toEqual({ ...applied, [CLOSED]: false, [SEALED]: false })
  }, 60_000)
})

describe('the owner’s check after 0047, which host speaks as a server’s agent (ADR-206)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0047.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const RLS = '0047 the hosts let in, with row-level security'
  const ENDS = 'a host ends as its server goes to its customer'
  const ONCE = 'a token lets one host in, under the server\'s own lock'
  const KEYS = 'one host a server, and a key let in once'
  const AS_OWNER = 'every door runs as its owner'
  const DOORS = 'the server opens and lets in, Rust Ops ends'
  const SERVER = 'the server reads the hosts and writes none'
  const OTHERS = 'neither a client nor Rust Ops touches the hosts'
  const applied = { [RLS]: true, [ENDS]: true, [ONCE]: true, [KEYS]: true, [AS_OWNER]: true, [DOORS]: true, [SERVER]: true, [OTHERS]: true }

  it('reads true in every column once 0047 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(applied)
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0047 has run and before the journal is there', async () => {
    const none = Object.fromEntries(Object.keys(applied).map((column) => [column, false]))
    expect(await verdictOf(async () => undefined, '0046_engine_keys_server_only.sql')).toEqual(none)
    expect(await verdictOf(async () => undefined, '0031_covers.sql')).toEqual(none)
  }, 120_000)

  it('names each thing that is not as it should be, and nothing beside it', async () => {
    const broken: readonly (readonly [string, readonly string[]])[] = [
      ['alter table public.ops_agents disable row level security', [RLS]],
      ['alter table public.ops_allocations disable trigger trg_ops_agents_end', [ENDS]],
      ['drop index public.ops_agents_one_host', [KEYS]],
      ['alter function public.ops_agent_standing(text) security invoker', [AS_OWNER]],
      ['grant execute on function public.ops_agent_enroll(uuid, text, text) to anon', [DOORS]],
      ['grant execute on function public.ops_agent_open(uuid, bigint, integer) to uwu_ops', [DOORS]],
      ['revoke execute on function public.ops_agents_unclaimed() from service_role', [DOORS]],
      ['revoke execute on function public.ops_agent_end(uuid) from uwu_ops', [DOORS]],
      ['grant update (public_key) on public.ops_agents to service_role', [SERVER]],
      ['grant select on public.ops_agents to uwu_ops', [OTHERS]],
    ]
    for (const [statement, columns] of broken) {
      const found = await verdictOf((db) => db.exec(statement))
      expect({ statement, found }).toEqual({ statement, found: { ...applied, ...Object.fromEntries(columns.map((column) => [column, false])) } })
    }
    const unlocked = readMigration('0047_ops_agents.sql').replaceAll(' for no key update;', ';')
    expect(await verdictOf((db) => db.exec(unlocked))).toEqual({ ...applied, [ONCE]: false })
  }, 480_000)

  it('is undone by the statements its header names, and may run again', async () => {
    const undo = readMigration('0047_ops_agents.sql').match(/^-- Undo:\n((?:--   .*\n)+)/m)?.[1]?.replace(/^--   /gm, '') ?? ''
    expect(undo).toContain('drop table public.ops_agents')
    const none = Object.fromEntries(Object.keys(applied).map((column) => [column, false]))
    expect(await verdictOf((db) => db.exec(undo))).toEqual(none)
    expect(await verdictOf(async (db) => (await db.exec(undo), db.exec(readMigration('0047_ops_agents.sql'))))).toEqual(applied)
  }, 180_000)
})

describe('the owner’s check after 0048, a server that comes back is reinstalled once (ADR-209)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0048.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const KIND = '0048 a reinstall is a command the journal takes'
  const APPROVED = 'only for a server whose return was approved'
  const ONCE = 'taken once in a generation, an order and an end once for good'
  const MOVES = 'the moves on either side of a reinstall wait for it'
  const AS_OWNER = 'both doors run as their owner'
  const DOORS = 'Rust Ops reserves, the server dispatches'
  const INDEX = 'servers are read by their stage through an index'
  const applied = { [KIND]: true, [APPROVED]: true, [ONCE]: true, [MOVES]: true, [AS_OWNER]: true, [DOORS]: true, [INDEX]: true }
  const missing = (...columns: string[]) => ({ ...applied, ...Object.fromEntries(columns.map((column) => [column, false])) })

  it('reads true in every column once 0048 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(applied)
  }, 60_000)

  it('names what 0048 brings before it has run, and fails on nothing before the journal is there', async () => {
    expect(await verdictOf(async () => undefined, '0047_ops_agents.sql')).toEqual(missing(KIND, APPROVED, ONCE, MOVES, INDEX))
    expect(await verdictOf(async () => undefined, '0031_covers.sql')).toEqual(missing(...Object.keys(applied)))
  }, 120_000)

  it('names each thing that is not as it should be, and nothing beside it', async () => {
    const body = (number: string, name: string): string =>
      new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`).exec(readMigration(number))?.[0] ?? ''
    const broken: readonly (readonly [string, readonly string[]])[] = [
      [body('0033_ops_journal.sql', 'ops_reserve'), [APPROVED]],
      [body('0035_ops_dispatches.sql', 'ops_dispatch_once'), [APPROVED]],
      [body('0041_ops_authority_settled.sql', 'ops_authority_held'), [MOVES]],
      ['alter table public.ops_allocations disable trigger trg_ops_authority_moves_forward', [MOVES]],
      ['drop index public.ops_intents_reinstalled_once', [ONCE]],
      ['drop index public.ops_intents_ordered_once', [ONCE]],
      [`create unique index ops_intents_accepted_once on public.ops_intents (server_id, kind) where outcome = 'accepted'`, [ONCE]],
      ['alter function public.ops_reserve(uuid, bigint, text, integer, text, integer) security invoker', [AS_OWNER]],
      ['grant execute on function public.ops_reserve(uuid, bigint, text, integer, text, integer) to service_role', [DOORS]],
      ['revoke execute on function public.ops_dispatch_once(uuid, bigint, text, integer) from service_role', [DOORS]],
      ['drop index public.idx_ops_allocations_stage', [INDEX]],
    ]
    for (const [statement, columns] of broken) {
      expect(statement).not.toBe('')
      expect({ statement, found: await verdictOf((db) => db.exec(statement)) }).toEqual({ statement, found: missing(...columns) })
    }
  }, 480_000)
})

describe('the owner’s check after 0049, the grants to export a person’s own videos (ADR-215)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0049.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const CLOSED = '0049 grants and exports, closed to clients'
  const ONCE = 'one grant a channel, one export at a time under it'
  const UNDER = "an export stands under its own organization's grant"
  const SAYS = "an export's record can only say what is so"
  const GOES = 'a grant goes with its person and its organization'
  const SERVER = 'the server reads and writes both'
  const CLIENTS = 'no client reads or writes either'
  const INDEXES = 'the reads have their indexes'

  it('reads true in every column once 0049 has run', async () => {
    const verdict = await verdictOf(async () => undefined)
    expect(Object.keys(verdict)).toEqual([CLOSED, ONCE, UNDER, SAYS, GOES, SERVER, CLIENTS, INDEXES])
    expect(Object.values(verdict)).toEqual(Array(8).fill(true))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0049 has run', async () => {
    const verdict = await verdictOf(async () => undefined, '0048_ops_reinstalls.sql')
    expect(Object.values(verdict)).toEqual(Array(8).fill(false))
  }, 60_000)

  it.each([
    ['alter table public.portability_grants disable row level security', CLOSED],
    ['alter table public.portability_exports disable row level security', CLOSED],
    ['alter table public.portability_grants drop constraint portability_grants_once', ONCE],
    ['drop index public.portability_exports_one_running', ONCE],
    ['alter table public.portability_exports drop constraint portability_exports_grant', UNDER],
    ['alter table public.portability_exports drop constraint portability_exports_addresses_when_complete', SAYS],
    ['alter table public.portability_exports drop constraint portability_exports_state_check', SAYS],
    ['alter table public.portability_grants drop constraint portability_grants_granted_by_fkey', GOES],
    ['revoke delete on public.portability_grants from service_role', SERVER],
    ['grant select on public.portability_exports to authenticated', CLIENTS],
    ['grant select (channel_id) on public.portability_grants to anon', CLIENTS],
    ['drop index public.idx_portability_exports_latest', INDEXES],
  ])('names what is not so after: %s', async (statement, column) => {
    const verdict = await verdictOf((db) => db.exec(statement))
    expect(Object.keys(verdict).filter((name) => !verdict[name])).toEqual([column])
  }, 60_000)
})

describe('the owner’s check after 0050, a rebuilt server waits for its new host (ADR-220)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0050.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const REMEMBERED = '0050 a host that comes early is remembered'
  const PRESENT = "what was seen is of the server's present generation"
  const MOVES = 'a rebuild and a return wait for the new host'
  const AS_OWNER = 'both doors run as their owner'
  const DOORS = 'the server lets a host in, Rust Ops asks what was seen'
  const applied = { [REMEMBERED]: true, [PRESENT]: true, [MOVES]: true, [AS_OWNER]: true, [DOORS]: true }
  const missing = (...columns: string[]) => ({ ...applied, ...Object.fromEntries(columns.map((column) => [column, false])) })
  const body = (number: string, name: string): string =>
    new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`).exec(readMigration(number))?.[0] ?? ''

  it('reads true in every column once 0050 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(applied)
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0050 has run', async () => {
    expect(await verdictOf(async () => undefined, '0049_portability_exports.sql')).toEqual(missing(...Object.keys(applied)))
    expect(await verdictOf(async () => undefined, '0031_covers.sql')).toEqual(missing(...Object.keys(applied)))
  }, 120_000)

  it.each([
    [body('0047_ops_agents.sql', 'ops_agent_enroll'), [REMEMBERED]],
    [body('0048_ops_reinstalls.sql', 'ops_authority_held'), [MOVES]],
    ['alter table public.ops_allocations disable trigger trg_ops_authority_moves_forward', [MOVES]],
    [`create or replace function public.ops_host_seen(p_server uuid) returns text language sql stable security definer set search_path = '' as $$ select 'let_in' $$`, [PRESENT]],
    ['alter function public.ops_host_seen(uuid) security invoker', [AS_OWNER]],
    ['grant execute on function public.ops_host_seen(uuid) to service_role', [DOORS]],
    ['revoke execute on function public.ops_agent_enroll(uuid, text, text) from service_role', [DOORS]],
  ])('names what is not so after: %.90s', async (statement, columns) => {
    expect(statement).not.toBe('')
    expect(await verdictOf((db) => db.exec(statement))).toEqual(missing(...columns))
  }, 60_000)
})

describe('the owner’s check after 0051, a person’s moves are a person’s (ADR-221)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0051.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const KEPT = '0051 whose word it was is kept'
  const RUST_OPS = "Rust Ops makes none of a person's moves"
  const OWNER = 'an owner asks, signed in lately'
  const LATE = "a rebuilt server's late host can still be let in"
  const AS_OWNER = 'each door runs as its owner'
  const DOORS = "each door is its caller's alone, the owner's still shut"
  const applied = { [KEPT]: true, [RUST_OPS]: true, [OWNER]: true, [LATE]: true, [AS_OWNER]: true, [DOORS]: true }
  const missing = (...columns: string[]) => ({ ...applied, ...Object.fromEntries(columns.map((column) => [column, false])) })
  const body = (number: string, name: string): string =>
    new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`).exec(readMigration(number))?.[0] ?? ''

  it('reads true in every column once 0051 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(applied)
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0051 has run', async () => {
    expect(await verdictOf(async () => undefined, '0050_ops_rebuilds.sql')).toEqual(missing(...Object.keys(applied)))
    expect(await verdictOf(async () => undefined, '0031_covers.sql')).toEqual(missing(...Object.keys(applied)))
  }, 120_000)

  it.each([
    ['alter table public.ops_intents drop column found_by', [KEPT]],
    [body('0042_ops_reports.sql', 'ops_move'), [RUST_OPS]],
    [body('0051_ops_asks.sql', 'ops_ask').replace(" and m.role = 'owner'", ''), [OWNER]],
    [body('0050_ops_rebuilds.sql', 'ops_agent_enroll'), [LATE]],
    [body('0047_ops_agents.sql', 'ops_agents_unclaimed'), [LATE]],
    ['alter function public.ops_resume(uuid, uuid, bigint, uuid) security invoker', [AS_OWNER]],
    ['grant execute on function public.ops_ask(uuid, bigint, text) to authenticated', [DOORS]],
    ['grant execute on function public.ops_move_by(uuid, bigint, text, text, uuid) to uwu_ops', [DOORS]],
    ['revoke execute on function public.ops_reinstall_found(uuid, uuid, bigint, uuid, boolean) from service_role', [DOORS]],
  ])('names what is not so after: %.90s', async (statement, columns) => {
    expect(statement).not.toBe('')
    expect(await verdictOf((db) => db.exec(statement))).toEqual(missing(...columns))
  }, 60_000)
})

describe('the owner’s check after 0052, what an organization has installed (W-222)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0052.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const CLOSED = '0052 product installs, closed to clients'
  const ONCE = "each write takes the organization's next version, once"
  const HOLDS = 'an install holds whole units under a tier, or none'
  const GOES = 'the installs go with their organization'
  const RACE = 'a decision made before another write is refused'
  const AS_OWNER = 'both doors run as their owner'
  const DOORS = 'the server reads, and writes through the doors alone'
  const applied = { [CLOSED]: true, [ONCE]: true, [HOLDS]: true, [GOES]: true, [RACE]: true, [AS_OWNER]: true, [DOORS]: true }
  const missing = (...columns: string[]) => ({ ...applied, ...Object.fromEntries(columns.map((column) => [column, false])) })
  const installWithout = (line: string): string => {
    const body = /create or replace function public\.product_install\([\s\S]*?\n\$\$;/.exec(readMigration('0052_product_installs.sql'))?.[0] ?? ''
    return body.includes(line) ? body.replace(line, '') : ''
  }

  it('reads true in every column once 0052 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(applied)
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0052 has run', async () => {
    expect(await verdictOf(async () => undefined, '0051_ops_asks.sql')).toEqual(missing(...Object.keys(applied)))
    expect(await verdictOf(async () => undefined, '0031_covers.sql')).toEqual(missing(...Object.keys(applied)))
  }, 120_000)

  it.each([
    ['alter table public.product_installs disable row level security', [CLOSED]],
    ['grant select on public.product_installs to authenticated', [CLOSED]],
    ['grant select (product) on public.product_installs to anon', [CLOSED]],
    ['alter table public.product_installs drop constraint product_installs_version', [ONCE]],
    ['alter table public.product_installs drop constraint product_installs_holding', [HOLDS]],
    ['alter table public.product_installs drop constraint product_installs_org_id_fkey', [GOES]],
    [installWithout('for no key update'), [RACE]],
    [installWithout('if p_seen is distinct from v_version then\n    return \'stale\';\n  end if;'), [RACE]],
    ['alter function public.product_uninstall(uuid, uuid) security invoker', [AS_OWNER]],
    ['grant insert on public.product_installs to service_role', [DOORS]],
    ['revoke select on public.product_installs from service_role', [DOORS]],
    ['grant execute on function public.product_uninstall(uuid, uuid) to authenticated', [DOORS]],
    ['revoke execute on function public.product_install(uuid, uuid, bigint, text, text, text, integer) from service_role', [DOORS]],
  ])('names what is not so after: %.90s', async (statement, columns) => {
    expect(statement).not.toBe('')
    expect(await verdictOf((db) => db.exec(statement))).toEqual(missing(...columns))
  }, 60_000)
})

describe('the owner’s check after 0053, what a managed server is to run (W-221)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0053.sql', import.meta.url)), 'utf8')
  // Right after 0053 unless a test says otherwise: 0054 replaces a body it reads, and the check reads both.
  const verdictOf = async (
    prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>,
    through = '0053_ops_releases.sql',
  ): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const CLOSED = '0053 releases, written by nobody and read by the server'
  const ONCE = "a server's number is given once, under its lock"
  const WHOLE = 'what is kept is whole, and names its own row'
  const BOOKS = 'a server with releases stays in the books'
  const PRESENT = "only the present generation's are kept, offered or reported"
  const IN = 'a host that was turned away is offered and heard nothing'
  const AS_OWNER = 'each release door runs as its owner'
  const DOORS = 'Rust Ops issues, and the server offers and hears'
  const WAITS = 'a server that comes back waits for its newest release'
  const applied = { [CLOSED]: true, [ONCE]: true, [WHOLE]: true, [BOOKS]: true, [PRESENT]: true, [IN]: true, [WAITS]: true, [AS_OWNER]: true, [DOORS]: true }
  const missing = (...columns: string[]) => ({ ...applied, ...Object.fromEntries(columns.map((column) => [column, false])) })
  const without = (name: string, text: string, by = ''): string => {
    const body = new RegExp(`create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`).exec(readMigration('0053_ops_releases.sql'))?.[0] ?? ''
    return body.includes(text) ? body.replaceAll(text, by) : ''
  }

  it('reads true in every column once 0053 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(applied)
  }, 60_000)

  // each replaces a body it reads
  it.each(['0054_ops_releases_refused.sql', '0060_ops_silent_hosts.sql'])('still reads true in every column once %s has run over it', async (later) => {
    expect(await verdictOf(async () => undefined, later)).toEqual(applied)
  }, 60_000)

  it.each([
    [' and r.generation >= v_since', ''],
    ['g.generation into v_server, v_since', '0 into v_server, v_since'],
  ])('after 0054, names a host heard of releases from before it was let in: %s', async (text, by) => {
    // from the start of a line: the undo in 0054's header holds 0053's body as well
    const body = /^create or replace function public\.ops_release_report\([\s\S]*?\n\$\$;/m.exec(readMigration('0054_ops_releases_refused.sql'))?.[0] ?? ''
    expect(body).toContain(text)
    expect(await verdictOf((db) => db.exec(body.replaceAll(text, by)), '0054_ops_releases_refused.sql')).toEqual(missing(PRESENT))
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0053 has run', async () => {
    expect(await verdictOf(async () => undefined, '0052_product_installs.sql')).toEqual(missing(...Object.keys(applied)))
    expect(await verdictOf(async () => undefined, '0031_covers.sql')).toEqual(missing(...Object.keys(applied)))
  }, 120_000)

  it.each([
    ['alter table public.ops_releases disable row level security', [CLOSED]],
    ['grant select on public.ops_releases to authenticated', [CLOSED]],
    ['grant update (ended) on public.ops_releases to service_role', [CLOSED]],
    ['revoke select on public.ops_releases from service_role', [CLOSED]],
    ['alter table public.ops_releases drop constraint ops_releases_number_once', [ONCE]],
    [without('ops_release_reserve', 'for no key update'), [ONCE]],
    ['alter table public.ops_releases drop constraint ops_releases_says_its_row', [WHOLE]],
    ['alter table public.ops_releases drop constraint ops_releases_allocation', [BOOKS]],
    [without('ops_release_newest', 'k.generation = a.generation', 'true'), [PRESENT]],
    [without('ops_release_report', ' and r.generation = v_generation'), [PRESENT]],
    [without('ops_release_newest', ' and g.ended_at is null'), [IN]],
    [without('ops_release_report', ' and g.ended_at is null'), [IN]],
    [without('ops_authority_held', "newest.ended is distinct from 'healthy'", 'false'), [WAITS]],
    [without('ops_authority_moves_forward', "        when 'unapplied' then 'before its host said that its newest release is healthy'\n"), [WAITS]],
    ['alter function public.ops_release_newest(text) security invoker', [AS_OWNER]],
    ['grant execute on function public.ops_release_keep(uuid, bigint, bigint, text, text, text) to service_role', [DOORS]],
    ['revoke execute on function public.ops_release_report(text, bigint, text) from service_role', [DOORS]],
  ])('names what is not so after: %.90s', async (statement, columns) => {
    expect(statement).not.toBe('')
    expect(await verdictOf((db) => db.exec(statement))).toEqual(missing(...columns))
  }, 60_000)
})

describe('the owner’s check after 0054, a release its host never began (W-321)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0054.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const CLOSED = '0054 its words, written by nobody and read by the server'
  const WHY = 'a release may end refused, and never without why'
  const BUSY = 'a release may be put off for work, and none is run over unasked'
  const SILENCE = "an engine's silence is kept from its first moment to its end"
  const IN = 'a host being turned away is waited for, then not heard'
  const GIVEN = 'a host is heard of what it was given, whatever moved since'
  const FIRST = 'the first word on how a release ended stands'
  const BACK = 'a release goes back only to what its host still holds'
  const DOORS = 'each door runs as its owner, for its own role alone'
  const applied = { [CLOSED]: true, [WHY]: true, [BUSY]: true, [SILENCE]: true, [IN]: true, [GIVEN]: true, [FIRST]: true, [BACK]: true, [DOORS]: true }
  const missing = (...columns: string[]) => ({ ...applied, ...Object.fromEntries(columns.map((column) => [column, false])) })
  // From the start of a line: the undo in 0054's header holds 0053's bodies of two of them as well.
  const bodyOf = (name: string, migration: string): string =>
    new RegExp(`^create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`, 'm').exec(readMigration(migration))?.[0] ?? ''
  const without = (name: string, text: string, by = ''): string => {
    const body = bodyOf(name, '0054_ops_releases_refused.sql')
    return body.includes(text) ? body.replaceAll(text, by) : ''
  }
  const ruled = (name: string, rule: string): string =>
    `alter table public.ops_releases drop constraint ${name}, add constraint ${name} check (${rule})`

  it('reads true in every column once 0054 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(applied)
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0054 has run', async () => {
    expect(await verdictOf(async () => undefined, '0053_ops_releases.sql')).toEqual(missing(...Object.keys(applied)))
    expect(await verdictOf(async () => undefined, '0031_covers.sql')).toEqual(missing(...Object.keys(applied)))
  }, 120_000)

  it.each([
    ['grant update (refusal) on public.ops_releases to service_role', [CLOSED]],
    ['grant update (over_work) on public.ops_releases to uwu_ops', [CLOSED]],
    ['grant select (refusal) on public.ops_releases to authenticated', [CLOSED]],
    ['revoke select on public.ops_releases from service_role', [CLOSED]],
    ['alter table public.ops_releases drop constraint ops_releases_refused_why', [WHY]],
    [ruled('ops_releases_ended_check', `ended in ('healthy', 'rolled_back', 'stuck', 'customer_busy')`), [WHY]],
    [ruled('ops_releases_ended_check', `ended in ('healthy', 'rolled_back', 'stuck', 'refused')`), [BUSY]],
    // a check passes on null, so this one lets a refusal through that says nothing
    [ruled('ops_releases_refused_why', `case when ended = 'refused' then refusal in ('unsigned', 'no_images') else refusal is null end`), [WHY]],
    [ruled('ops_releases_refused_why', `case when ended = 'refused' then coalesce(refusal in ('unsigned', 'unexplained_journal'), false) else refusal is null end`), [WHY]],
    ['alter table public.ops_releases alter column over_work set default true', [BUSY]],
    ['alter table public.ops_releases alter column over_work drop not null', [BUSY]],
    [without('ops_release_unheard', 'coalesce(r.unheard_since, clock_timestamp())', 'clock_timestamp()'), [SILENCE]],
    [without('ops_release_unheard', 'for no key update'), [SILENCE]],
    [without('ops_release_unheard', ' and r.generation = v_generation'), [SILENCE]],
    [without('ops_release_unheard', 'r.ended is null and '), [SILENCE]],
    [without('ops_release_unheard', ' and r.kept_at is not null'), [SILENCE]],
    [without('ops_release_refuse', 'for no key update'), [IN]],
    [without('ops_release_refuse', ' and g.ended_at is null'), [IN]],
    [without('ops_release_put_off', 'for no key update'), [IN]],
    [without('ops_release_report', 'for no key update'), [IN]],
    [without('ops_release_report', ' and g.ended_at is null'), [IN]],
    [without('ops_release_refuse', ' and r.generation >= v_since'), [GIVEN]],
    [without('ops_release_refuse', ' and r.kept_at is not null'), [GIVEN]],
    [without('ops_release_report', ' and r.generation >= v_since'), [GIVEN]],
    [without('ops_release_report', ' and r.kept_at is not null'), [GIVEN]],
    [without('ops_release_put_off', ' and r.generation = v_generation'), [GIVEN]],
    [without('ops_release_put_off', ' and r.kept_at is not null'), [GIVEN]],
    [without('ops_release_report', 'if v_ended is null then', 'if true then'), [FIRST]],
    [without('ops_release_refuse', 'if v_ended is null then', 'if true then'), [FIRST]],
    [without('ops_release_put_off', 'if v_ended is null then', 'if true then'), [FIRST]],
    [without('ops_release_reserve', " and i.outcome = 'accepted'"), [BACK]],
    [without('ops_release_reserve', " and n.refusal = 'no_way_back'"), [BACK]],
    [without('ops_release_reserve', 'v_generation, v_healthy);', 'v_generation, null);'), [BACK]],
    // 0053 run again over 0054 puts its own bodies back
    [bodyOf('ops_release_reserve', '0053_ops_releases.sql'), [BACK]],
    [bodyOf('ops_release_report', '0053_ops_releases.sql'), [GIVEN]],
    ['grant update (way_back) on public.ops_releases to uwu_ops', [CLOSED]],
    ['grant update (unheard_since) on public.ops_releases to service_role', [CLOSED]],
    ['alter function public.ops_release_reserve(uuid, bigint) security invoker', [DOORS]],
    ['alter function public.ops_release_refuse(text, bigint, text) security invoker', [DOORS]],
    ['alter function public.ops_release_report(text, bigint, text) security invoker', [DOORS]],
    ['alter function public.ops_release_put_off(uuid, bigint) reset search_path', [DOORS]],
    ['alter function public.ops_release_unheard(uuid, bigint, boolean) security invoker', [DOORS]],
    ['alter function public.ops_release_keep_over_work(uuid, bigint, bigint, text, text, text) security invoker', [DOORS]],
    ['grant execute on function public.ops_release_refuse(text, bigint, text) to uwu_ops', [DOORS]],
    ['grant execute on function public.ops_release_put_off(uuid, bigint) to authenticated', [DOORS]],
    ['grant execute on function public.ops_release_unheard(uuid, bigint, boolean) to uwu_ops', [DOORS]],
    ['grant execute on function public.ops_release_keep_over_work(uuid, bigint, bigint, text, text, text) to service_role', [DOORS]],
    ['revoke execute on function public.ops_release_refuse(text, bigint, text) from service_role', [DOORS]],
    ['revoke execute on function public.ops_release_keep_over_work(uuid, bigint, bigint, text, text, text) from uwu_ops', [DOORS]],
  ])('names what is not so after: %.90s', async (statement, columns) => {
    expect(statement).not.toBe('')
    expect(await verdictOf((db) => db.exec(statement))).toEqual(missing(...columns))
  }, 60_000)
})

describe('every owner’s check', () => {
  // production holds 0031 and below; a migration whose check was never written was never asked of the owner either (ME-312)
  it('is there for each migration production does not hold yet', () => {
    const named = (folder: string): string[] => readdirSync(new URL(`../../../../supabase/${folder}/`, import.meta.url)).filter((file) => file.endsWith('.sql'))
    const waiting = named('migrations').map((file) => file.slice(0, 4)).filter((number) => number > '0031')
    expect(waiting.length).toBeGreaterThan(0)
    expect(waiting.filter((number) => !named('checks').includes(`after-${number}.sql`))).toEqual([])
  })

  // Postgres cuts a name past 63 bytes with a notice alone, so a longer column reads under another name (ME-265)
  it('names each column in 63 bytes at most', () => {
    const checks = new URL('../../../../supabase/checks/', import.meta.url)
    const long = readdirSync(checks)
      .filter((file) => file.endsWith('.sql'))
      .flatMap((file) => [...readFileSync(fileURLToPath(new URL(file, checks)), 'utf8').matchAll(/\bas "([^"]+)"/g)].map((m) => `${file}: ${m[1]}`))
      .filter((entry) => Buffer.byteLength(entry.slice(entry.indexOf(': ') + 2)) > 63)
    expect(long).toEqual([])
  })
})

describe('the owner’s check after 0055, the company’s side of Vault (W-318)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0055.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const CLOSED = '0055 vault tables, closed to clients'
  const TENANT = 'a grant and a call stay within their organization'
  const ONE = 'one record for each request of a consumer'
  const GOES = 'all three go with their organization'
  const FROZEN = 'a call that ended stays as it ended'
  const RACE = 'a decision made before another write is refused'
  const AS_OWNER = 'every door runs as its owner'
  const DOORS = 'the server reads, and writes through the doors alone'
  const applied = { [CLOSED]: true, [TENANT]: true, [ONE]: true, [GOES]: true, [FROZEN]: true, [RACE]: true, [AS_OWNER]: true, [DOORS]: true }
  const missing = (...columns: string[]) => ({ ...applied, ...Object.fromEntries(columns.map((column) => [column, false])) })
  const writeWithout = (line: string): string => {
    const body = /create or replace function public\.vault_write\([\s\S]*?\n\$\$;/.exec(readMigration('0055_vault_functions.sql'))?.[0] ?? ''
    return body.includes(line) ? body.replace(line, '') : ''
  }

  it('reads true in every column once 0055 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(applied)
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0055 has run', async () => {
    expect(await verdictOf(async () => undefined, '0053_ops_releases.sql')).toEqual(missing(...Object.keys(applied)))
    expect(await verdictOf(async () => undefined, '0031_covers.sql')).toEqual(missing(...Object.keys(applied)))
  }, 120_000)

  it.each([
    ['alter table public.vault_consumers disable row level security', [CLOSED]],
    ['grant select (secret_digest) on public.vault_consumers to anon', [CLOSED]],
    ['alter table public.vault_grants drop constraint vault_grants_consumer', [TENANT]],
    ['alter table public.vault_invocations drop constraint vault_invocations_address', [ONE]],
    ['alter table public.vault_consumers drop constraint vault_consumers_org_id_fkey', [GOES]],
    ['alter table public.vault_invocations disable trigger vault_invocations_frozen', [FROZEN]],
    [writeWithout('for no key update'), [RACE]],
    [writeWithout('or p_seen is distinct from v_revision'), [RACE]],
    ['alter function public.vault_view(uuid, uuid, text) security invoker', [AS_OWNER]],
    ['grant execute on function public.vault_view(uuid, uuid, text) to authenticated', [DOORS]],
    ['grant insert on public.vault_grants to service_role', [DOORS]],
  ])('names what is not so after: %.90s', async (statement, columns) => {
    expect(statement).not.toBe('')
    expect(await verdictOf((db) => db.exec(statement))).toEqual(missing(...columns))
  }, 60_000)
})

describe('the owner’s check after 0057, the server’s row drawn from the journal', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0057.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const ROLES = '0057 no role of the API or of Rust Ops draws a row'
  const HEARD = 'each word of the journal draws its server'
  const HARMLESS = 'a row that cannot be drawn never stops the journal'
  const OWNER = 'the drawing runs as its owner'
  const TRUE = "every server's row says what its journal says"
  const COLUMNS = [ROLES, HEARD, HARMLESS, OWNER, TRUE]
  const missing = (...wrong: string[]): Verdict => Object.fromEntries(COLUMNS.map((column) => [column, !wrong.includes(column)]))

  // one server the journal holds, whose row was then written by hand
  const behind = async (db: Awaited<ReturnType<typeof freshDatabase>>): Promise<void> => {
    const person = await createUser(db, 'owner@check.test')
    const { rows } = await db.query<{ org_id: string }>('select org_id from public.memberships where user_id = $1', [person.id])
    const server = await db.query<{ id: string }>(`insert into public.managed_servers (org_id, provider) values ($1, 'contabo') returning id`, [rows[0]?.org_id])
    await db.query('select public.ops_adopt($1)', [server.rows[0]?.id])
    await db.query(`select * from public.ops_reserve($1, 1, 'create', 1, 'ops-a', 120)`, [server.rows[0]?.id])
    await db.query(`update public.managed_servers set status = 'ready' where id = $1`, [server.rows[0]?.id])
  }

  it('reads true in every column once 0057 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(missing())
  }, 60_000)

  it('reads false in every column before it, and still answers', async () => {
    expect(await verdictOf(async () => undefined, '0056_tenant_safe_links.sql')).toEqual(missing(...COLUMNS))
  }, 60_000)

  it.each([
    ['grant execute on function public.ops_server_draw(uuid) to service_role', [ROLES]],
    ['grant execute on function public.ops_server_picture(uuid) to uwu_ops', [ROLES]],
    ['drop trigger trg_ops_server_drawn on public.ops_releases', [HEARD]],
    ['alter table public.ops_intents disable trigger trg_ops_server_drawn', [HEARD]],
    ['alter function public.ops_server_drawn() reset lock_timeout', [HARMLESS]],
    ['alter function public.ops_server_draw(uuid) security invoker', [OWNER]],
    ['alter function public.ops_server_drawn() reset search_path', [OWNER]],
  ])('names what is not so after: %.90s', async (statement, columns) => {
    expect(await verdictOf((db) => db.exec(statement))).toEqual(missing(...columns))
  }, 60_000)

  it('names a row that no longer says what its journal says', async () => {
    expect(await verdictOf(behind)).toEqual(missing(TRUE))
  }, 60_000)
})

describe('the owner’s check after 0060, when a host last asked and what only its silence tells', () => {
  const MIGRATION = '0060_ops_silent_hosts.sql'
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../supabase/checks/after-0060.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through?: string): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const CLOSED = '0060 its moments, written by nobody and read by the server'
  const KEPT = 'both doors a host asks at keep when, and answer who is in'
  const FREE = 'keeping when never costs a host its answer'
  const SILENT = 'a host that stopped asking is told of once'
  const UNENDED = 'a release that never ended is told of once'
  const DOORS = 'each runs as its owner, for the server alone'
  const COLUMNS = [CLOSED, KEPT, FREE, SILENT, UNENDED, DOORS]
  const missing = (...wrong: string[]): Verdict => Object.fromEntries(COLUMNS.map((column) => [column, !wrong.includes(column)]))
  // From the start of a line: the undo in its header holds the bodies it replaced.
  const without = (name: string, text: string, by = ''): string => {
    const body = new RegExp(`^create or replace function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`, 'm').exec(readMigration(MIGRATION))?.[0] ?? ''
    return body.includes(text) ? body.replaceAll(text, by) : ''
  }

  it('reads true in every column once 0060 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(missing())
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0060 has run and before the journal is there', async () => {
    expect(await verdictOf(async () => undefined, '0059_one_live_install.sql')).toEqual(missing(...COLUMNS))
    expect(await verdictOf(async () => undefined, '0031_covers.sql')).toEqual(missing(...COLUMNS))
  }, 120_000)

  it.each([
    ['grant update (asked_at) on public.ops_agents to service_role', [CLOSED]],
    ['grant select (told_at) on public.ops_releases to authenticated', [CLOSED]],
    ['revoke select on public.ops_agents from service_role', [CLOSED]],
    ['alter table public.ops_releases rename column told_at to said_at', [CLOSED]],
    ['alter function public.ops_agent_standing(text) stable', [KEPT]],
    [without('ops_release_newest', 'select public.ops_agent_asked(p_key);'), [KEPT]],
    [without('ops_agent_standing', ' and g.ended_at is null'), [KEPT]],
    [without('ops_agent_asked', "current_setting('transaction_read_only')::boolean", 'false'), [FREE]],
    [without('ops_agent_asked', ' skip locked'), [FREE]],
    [without('ops_agent_asked', ' and i.ended_at is null'), [FREE]],
    [without('ops_agent_asked', "interval '10 minutes'", "interval '0 minutes'"), [FREE]],
    [without('ops_agents_silent', 'and (g.told_at is null or g.told_at < g.asked_at)'), [SILENT]],
    [without('ops_agents_silent', ' skip locked'), [SILENT]],
    [without('ops_agents_silent', 'g.ended_at is null', 'true'), [SILENT]],
    [without('ops_releases_unended', ' and r.told_at is null'), [UNENDED]],
    [without('ops_releases_unended', ' and g.asked_at > r.kept_at'), [UNENDED]],
    [without('ops_releases_unended', ' and r.ended is null'), [UNENDED]],
    [without('ops_releases_unended', ' skip locked'), [UNENDED]],
    ['alter function public.ops_agent_asked(text) security invoker', [DOORS]],
    ['alter function public.ops_agents_silent(integer) reset search_path', [DOORS]],
    ['grant execute on function public.ops_agent_asked(text) to service_role', [DOORS]],
    ['grant execute on function public.ops_releases_unended(integer) to uwu_ops', [DOORS]],
    ['revoke execute on function public.ops_release_newest(text) from service_role', [DOORS]],
  ])('names what is not so after: %.90s', async (statement, columns) => {
    expect(statement).not.toBe('')
    expect(await verdictOf((db) => db.exec(statement))).toEqual(missing(...columns))
  }, 60_000)
})
