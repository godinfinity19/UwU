import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { createUser, freshDatabase, readMigration } from '../harness'
import { type Verdict } from './verdict'

describe('the owner’s check after 0054, a release its host never began (W-321)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0054.sql', import.meta.url)), 'utf8')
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

describe('the owner’s check after 0055, the company’s side of Vault (W-318)', () => {
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0055.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0057.sql', import.meta.url)), 'utf8')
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
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0060.sql', import.meta.url)), 'utf8')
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
