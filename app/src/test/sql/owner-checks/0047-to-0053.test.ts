import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { freshDatabase, readMigration } from '../harness'
import { BEFORE_THE_SENDER, type Verdict } from './verdict'

describe('the owner’s check after 0047, which host speaks as a server’s agent (ADR-206)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0047.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through = BEFORE_THE_SENDER): Promise<Verdict> => {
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0048.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through = BEFORE_THE_SENDER): Promise<Verdict> => {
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0049.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0050.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0051.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0052.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0053.sql', import.meta.url)), 'utf8')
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
