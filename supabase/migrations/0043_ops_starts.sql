-- ============================================================================
-- 0043: no work starts on a server its handover has begun, and the intake is frozen only once every start allowed
-- before it has settled (ADR-199, W-220 (٣)).
--
-- The product keeps a run's row only after the engine accepted the run, and a publication reads its clip off the
-- server with no row of its own there, so nothing in the database says that a start is on its way: a handover asked
-- for in between froze an intake that was still letting one through. Now a door of the product that starts work on a
-- server's engine takes a lease first:
--   · `ops_start_open` allows a start only while the company holds the server (`managed`), and keeps its lease in
--     `ops_starts` before the door calls the engine; at any other stage it answers `held`, and the door calls nothing;
--   · `ops_start_close` lets the lease go once the start is settled: the engine refused it, or took it and the
--     product keeps the work in its own rows. A start whose answer never came is marked unknown, and stays until
--     someone finds out;
--   · `ops_report` answers `starting`, and writes nothing, when the product reports its intake frozen while a start
--     is still on its way. A lease its door never came back to holds the freeze for its fifteen minutes and no longer:
--     past them it counts as unknown, for the drain to put before a person.
-- A start reads the server's stage under a shared lock on its allocation: starts never wait for each other, a start
-- waits for a move in flight, and a move for the starts being allowed, so none is allowed on a stage that has ended.
-- `ops_starts` holds only the starts not settled yet; what a start became is in the product's own rows.
-- The product's server calls the two doors. `ops_report` stays its owner's to call until the product's own freeze and
-- drain are built (W-220).
--
-- Expand only: a table, two functions, and one body replaced.
-- Undo: `ops_report` back to 0042's body, then
--   drop function public.ops_start_open(uuid, uuid, uuid, text);
--   drop function public.ops_start_close(uuid, uuid, text);
--   drop table public.ops_starts;
-- ============================================================================

begin;

-- 0043 replaces 0042's body of `ops_report`. Run before 0042, 0042 would then put back a body that reads no start;
-- that order is refused here, out loud.
do $$
begin
  if to_regprocedure('public.ops_report(uuid, uuid, bigint, text, integer, text)') is null then
    raise exception '0043 runs after 0042: the report it teaches to wait for the starts does not exist yet'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── the starts on their way ──────────────────────────────────────────────────────

create table if not exists public.ops_starts (
  -- The door's own ticket, made before it asks: an answer lost on the way back is asked for again, never doubled.
  id          uuid primary key,
  server_id   uuid not null,
  org_id      uuid not null,
  generation  bigint not null check (generation > 0),
  -- By how an answer that never came is found out: at the engine's runs, at the platform, or at the workflow itself.
  kind        text not null check (kind in ('run', 'publication', 'change')),
  opened_at   timestamptz not null default clock_timestamp(),
  -- Fifteen minutes is the longest a queue or a scheduled invocation of the product's Worker lives.
  -- https://developers.cloudflare.com/workers/platform/limits/ (read 2026-12-21)
  expires_at  timestamptz not null default clock_timestamp() + interval '15 minutes',
  unknown_at  timestamptz,
  constraint ops_starts_allocation foreign key (server_id, org_id)
    references public.ops_allocations (server_id, org_id) on delete restrict
);

create index if not exists ops_starts_by_server on public.ops_starts (server_id, org_id);

comment on table public.ops_starts is
  'The starts of work on a managed server not settled yet, one lease each: on its way until expires_at, unknown past it '
  'or once marked. Written only through ops_start_open and ops_start_close.';
comment on column public.ops_starts.generation is
  'The generation of the server''s authority the start was allowed under.';
comment on column public.ops_starts.unknown_at is
  'When the product said it could not tell whether the engine took the start; null while it is on its way.';

alter table public.ops_starts enable row level security;

revoke all on public.ops_starts from anon, authenticated, service_role, uwu_ops;
grant select on public.ops_starts to service_role;

-- ── the product's doors ──────────────────────────────────────────────────────────

-- Allow a start of work on a server, or not, under a ticket its door made for that start alone. It answers `open`, and
-- the lease is kept; `held` once the company no longer holds the server or its handover began; or `unadopted` when the
-- journal does not hold the server, which fences nothing there. A door whose answer was lost asks again under the same
-- ticket: the start is still the one allowed while the freeze waits for its lease, and is held once it no longer does.
-- A server of another organization is a mistaken caller's, refused: `unadopted` would let its start through.
create or replace function public.ops_start_open(p_ticket uuid, p_server uuid, p_org uuid, p_kind text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org         uuid;
  v_stage       text;
  v_generation  bigint;
  v_lease       public.ops_starts%rowtype;
begin
  if p_server is null then
    raise exception 'a start names its server' using errcode = 'invalid_parameter_value';
  end if;
  -- Shared: against a move, which takes the row for itself, and never against another start.
  select a.org_id, a.stage, a.generation into v_org, v_stage, v_generation
    from public.ops_allocations a
   where a.server_id = p_server
     for share;
  if not found then
    return 'unadopted';
  end if;
  if p_org is distinct from v_org then
    raise exception 'server %: not in the journal under that organization', p_server
      using errcode = 'invalid_parameter_value';
  end if;
  if v_stage = 'managed' then
    insert into public.ops_starts (id, server_id, org_id, generation, kind)
    values (p_ticket, p_server, v_org, v_generation, p_kind)
    on conflict (id) do nothing;
  end if;
  select * into v_lease from public.ops_starts s where s.id = p_ticket;
  if not found then
    return 'held';
  end if;
  if v_lease.server_id <> p_server then
    raise exception 'server %: that ticket is another server''s start', p_server
      using errcode = 'invalid_parameter_value';
  end if;
  -- The clock is read under the lock: a freeze written before it read an earlier one, and found the lease ended too.
  return case when v_lease.unknown_at is null and v_lease.expires_at > clock_timestamp() then 'open' else 'held' end;
end
$$;

-- Settle a start by its ticket: `settled` once the engine refused it or took it, which lets the lease go, and
-- `unknown` when no answer says which, which keeps it for someone to find out and settle later. A door that settles a
-- start the engine took keeps the work's own row first: between the two the work would be nowhere. It answers
-- `closed`, or `missing` when that organization has no such start left, which is what a second `settled` finds.
create or replace function public.ops_start_close(p_ticket uuid, p_org uuid, p_outcome text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_outcome is null or p_outcome not in ('settled', 'unknown') then
    raise exception 'a start is settled or unknown, never %', coalesce(p_outcome, 'null')
      using errcode = 'invalid_parameter_value';
  end if;
  if p_outcome = 'settled' then
    delete from public.ops_starts s where s.id = p_ticket and s.org_id = p_org;
  else
    update public.ops_starts s
       set unknown_at = coalesce(s.unknown_at, clock_timestamp())
     where s.id = p_ticket and s.org_id = p_org;
  end if;
  return case when found then 'closed' else 'missing' end;
end
$$;

-- ── the freeze waits for them ────────────────────────────────────────────────────

-- 0042's door, with the starts read before a freeze is written: it answers `written`, `starting`, `stale` or
-- `unadopted`.
create or replace function public.ops_report(
  p_server uuid, p_org uuid, p_seen bigint, p_fact text, p_unknown integer, p_export text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage     text;
  v_revision  bigint;
begin
  if p_fact is null or p_fact not in ('intake_frozen', 'drained') then
    raise exception 'the product reports no fact named %', coalesce(p_fact, 'null')
      using errcode = 'invalid_parameter_value';
  end if;
  -- The allocation row first, as every door of the journal: a report waits for a move in flight, and a move for a
  -- report, so a move reads the report that stands when it moves.
  select a.stage, a.revision into v_stage, v_revision
    from public.ops_allocations a
   where a.server_id = p_server and a.org_id = p_org
     for no key update;
  if not found then
    return 'unadopted';
  end if;
  if p_seen is distinct from v_revision then
    return 'stale';
  end if;
  if (p_fact = 'intake_frozen' and v_stage <> 'handover_requested') or (p_fact = 'drained' and v_stage <> 'draining') then
    raise exception 'server %: % is not awaited at %', p_server, p_fact, v_stage
      using errcode = 'invalid_parameter_value';
  end if;
  -- No start is allowed at this stage, so the ones still on their way can only end.
  if p_fact = 'intake_frozen' and exists (
       select 1 from public.ops_starts s
        where s.server_id = p_server and s.unknown_at is null and s.expires_at > now()) then
    return 'starting';
  end if;
  insert into public.ops_reports (server_id, org_id, revision, fact, unknown_effects, export)
  values (p_server, p_org, v_revision, p_fact, p_unknown, p_export)
  on conflict (server_id, revision) do update
     set fact = excluded.fact, unknown_effects = excluded.unknown_effects, export = excluded.export, reported_at = now();
  return 'written';
end
$$;

-- `create or replace` keeps 0042's grants on `ops_report`; they are said again so this file reads whole.
revoke execute on function
  public.ops_start_open(uuid, uuid, uuid, text),
  public.ops_start_close(uuid, uuid, text),
  public.ops_report(uuid, uuid, bigint, text, integer, text)
from public, anon, authenticated, service_role, uwu_ops;

grant execute on function
  public.ops_start_open(uuid, uuid, uuid, text),
  public.ops_start_close(uuid, uuid, text)
to service_role;

commit;
