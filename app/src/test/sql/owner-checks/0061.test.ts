import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

import { freshDatabase, readMigration } from '../harness'
import { BEFORE_THE_SENDER, type Verdict } from './verdict'

describe('the owner’s check after 0061, who may order a server and how much (ADR-249)', () => {
  const MIGRATION = '0061_ops_order_limits.sql'
  const check = (): string => readFileSync(fileURLToPath(new URL('../../../../../supabase/checks/after-0061.sql', import.meta.url)), 'utf8')
  const verdictOf = async (prepare: (db: Awaited<ReturnType<typeof freshDatabase>>) => Promise<unknown>, through = MIGRATION): Promise<Verdict> => {
    const db = await freshDatabase({ through })
    await prepare(db)
    const { rows } = await db.query<Verdict>(check())
    await db.close()
    return rows[0] ?? {}
  }
  const LIMITS = '0061 its limits, written by nobody and read by the server'
  const TERMS = 'a server is wanted on whole terms, or bought on none'
  const FOLLOWS = 'an end that is wanted stays wanted as its server moves on'
  const RECEIPT = 'a receipt keeps its order, its answer and its last day'
  const ONE_OWNER = 'a server at a provider is ordered for one organization'
  const COUNTED = 'orders are counted one at a time, and none without limits'
  const WANTED = 'nothing is sent that is not wanted, held or never ordered'
  const SETTLED = 'Rust Ops writes of a command only what its receipt says'
  const BACK = 'a command that never left gives its attempt back'
  const TOLD = 'a wish that waits or is not done is told to a person once'
  const DOORS = 'each door runs as its owner, for its own callers alone'
  const COLUMNS = [LIMITS, TERMS, FOLLOWS, RECEIPT, ONE_OWNER, COUNTED, WANTED, SETTLED, BACK, TOLD, DOORS]
  const missing = (...wrong: string[]): Verdict => Object.fromEntries(COLUMNS.map((column) => [column, !wrong.includes(column)]))
  // From the start of a line: the undo in its header holds the bodies it replaced.
  const without = (name: string, text: string, by = ''): string => {
    const body = new RegExp(`^create (?:or replace )?function public\\.${name}\\([\\s\\S]*?\\n\\$\\$;`, 'm').exec(readMigration(MIGRATION))?.[0] ?? ''
    return body.includes(text) ? body.replace(/^create function/, 'create or replace function').replaceAll(text, by) : ''
  }

  it('reads true in every column once 0061 has run', async () => {
    expect(await verdictOf(async () => undefined)).toEqual(missing())
  }, 60_000)

  it('reads false in every column, and fails on nothing, before 0061 has run and before the journal is there', async () => {
    expect(await verdictOf(async () => undefined, BEFORE_THE_SENDER)).toEqual(missing(...COLUMNS))
    expect(await verdictOf(async () => undefined, '0031_covers.sql')).toEqual(missing(...COLUMNS))
  }, 120_000)

  it.each([
    ['alter table public.ops_limits disable row level security', [LIMITS]],
    ['grant update (servers) on public.ops_limits to service_role; grant insert on public.ops_limits to service_role', [LIMITS]],
    ['grant select on public.ops_limits to uwu_ops', [LIMITS]],
    ['alter table public.ops_desires drop constraint ops_desires_terms', [TERMS]],
    ['alter table public.ops_desires drop constraint ops_desires_handed_end', [TERMS]],
    ['alter table public.ops_desires drop constraint ops_desires_waits', [TERMS]],
    ['alter table public.ops_allocations disable trigger ops_desires_end_follows', [FOLLOWS]],
    ['alter table public.ops_dispatches drop constraint ops_dispatches_terms', [RECEIPT]],
    ['alter table public.ops_dispatches drop constraint ops_dispatches_ends_on', [RECEIPT]],
    ['alter table public.ops_dispatches alter column kind drop not null', [RECEIPT]],
    ['drop index public.ops_dispatches_one_owner', [ONE_OWNER]],
    [without('ops_dispatch_once', "perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('public.ops_limits', 0));"), [COUNTED]],
    [without('ops_dispatch_once', "'read committed'", "'repeatable read'"), [COUNTED]],
    [without('ops_within_limits', 'today, kept), false)', 'today, kept), true)'), [COUNTED]],
    [without('ops_within_limits', ' and kept.cents + p_monthly_cents <= l.monthly_cents'), [COUNTED]],
    [without('ops_within_limits', 'today.every < l.wipes_a_day', 'true'), [COUNTED]],
    [without('ops_within_limits', ' and today.theirs < l.ends_a_day_each'), [COUNTED]],
    [without('ops_within_limits', "count(*) filter (where d.answer is distinct from 'refused')", 'count(*)'), [COUNTED]],
    [without('ops_dispatch_once', ' or v_wish.product is null'), [WANTED]],
    [without('ops_dispatch_once', "v_wish.desired is distinct from 'ended'", 'false'), [WANTED]],
    [without('ops_dispatch_once', ' and not v_wish.though_handed'), [WANTED]],
    [without('ops_dispatch_once', "interval '24 hours'", "interval '90 days'"), [WANTED]],
    [without('ops_dispatch_once', 'v_order.provider_ref is null', 'false'), [WANTED]],
    [without('ops_settle', 'p_provider_ref is distinct from v_sent.provider_ref', 'false'), [SETTLED]],
    [without('ops_settle', 'v_sent.answer is distinct from p_outcome', 'false'), [SETTLED]],
    [without('ops_settle', 'if v_left then', 'if false then'), [BACK]],
    [without('ops_dispatch_back', ' and d.answer is null'), [BACK]],
    ['alter table public.ops_intents disable trigger trg_ops_server_undrawn', [BACK]],
    [without('ops_desire_waits', ' and d.waits_for is distinct from p_for'), [TOLD]],
    [without('ops_desires_undone', 'd.told_at is null', 'true'), [TOLD]],
    [without('ops_desires_undone', 'then not o.ordered', 'then false'), [TOLD]],
    ['grant execute on function public.ops_desires_undone(integer) to uwu_ops', [DOORS]],
    ['revoke execute on function public.ops_host_seen(uuid) from uwu_provider', [DOORS]],
    ['alter function public.ops_dispatch_once(uuid, bigint, text, integer) security invoker', [DOORS]],
    ['grant execute on function public.ops_dispatch_once(uuid, bigint, text, integer) to service_role', [DOORS]],
    ['grant execute on function public.ops_agent_open(uuid, bigint, integer) to service_role', [DOORS]],
    ['grant execute on function public.ops_dispatch_found(bigint, text, text, date, uuid, text) to service_role', [DOORS]],
    ['grant execute on function public.ops_within_limits(text, uuid, integer) to uwu_provider', [DOORS]],
    ['revoke execute on function public.ops_settle(bigint, bigint, text, text) from uwu_ops', [DOORS]],
  ])('names what is not so after: %s', async (statement, columns) => {
    expect(statement).not.toBe('')
    expect(await verdictOf((db) => db.exec(statement))).toEqual(missing(...columns))
  }, 60_000)
})
