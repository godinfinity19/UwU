import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { freshDatabase, readMigration } from '../harness'
import { BEFORE_THE_SENDER, type Verdict } from './verdict'

describe('the owner’s check after 0036, what the product wants of each server (ADR-191)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0036.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through = BEFORE_THE_SENDER): Promise<Verdict> => {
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0037.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0038.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0039.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0040.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0041.sql', import.meta.url)), 'utf8')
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
