import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { freshDatabase, readMigration } from '../harness'
import { type Verdict } from './verdict'

describe('the owner’s check after 0042, a server handed over on the facts the product reports (ADR-198)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0042.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0043.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0044.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0045.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0046.sql', import.meta.url)), 'utf8')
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
