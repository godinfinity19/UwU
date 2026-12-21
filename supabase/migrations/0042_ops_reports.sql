-- ============================================================================
-- 0042: a server is handed over on the facts the product reports, never on its mover's word (ADR-198, W-220 (٣),
-- W-257's second half).
--
-- Of a server's handover the product owns two steps: it freezes its intake, so no new work starts on the server, and
-- it drains the work in flight, counting the effects it could not settle and building the customer's export, or
-- recording that the owner waived it. Rust Ops alone moves who holds the server (0039), and until now its door took
-- its caller's word for both: `drained` carried a count and an export the door never saw. Now the product reports
-- each fact to the journal, and the door reads it:
--   · `ops_reports` keeps one report per server and revision, written only through `ops_report`, against the revision
--     its writer read, for a fact the server's stage awaits (`intake_frozen` at `handover_requested`, `drained` at
--     `draining`): the latest within a revision stands, and every revision's is kept, under the server's allocation;
--   · `ops_move` answers `unreported`, and moves nothing, when the move stands on a report that is not there at the
--     revision it moves from: the freeze on the intake frozen, the seal on a drain that left nothing unknown with its
--     export verified or waived, a person's review on a drain that left something unknown;
--   · the row's trigger refuses the same moves by any other hand, the owner's included: the hand reports first.
-- A report and a move take turns on the allocation's lock, which every door of the journal takes first (0033): a
-- seal that waited for a report withdrawing its export reads the withdrawal, and moves nothing.
-- Nothing but the tables' owner calls `ops_report` yet: the product's own steps are granted it when they are built
-- (W-220). Rust Ops and the server read the reports; no page or visitor does.
--
-- Expand only: a table, two functions, and two bodies replaced.
-- Undo: `ops_move` and `ops_authority_moves_forward` back to 0041's bodies, then
--   drop function public.ops_report(uuid, uuid, bigint, text, integer, text);
--   drop function public.ops_authority_unreported(uuid, bigint, text, text);
--   drop table public.ops_reports;
-- ============================================================================

begin;

-- 0042 replaces 0041's bodies of the door and the trigger. Run before 0041, 0041 would then put back bodies that read
-- no report; that order is refused here, out loud.
do $$
begin
  if to_regprocedure('public.ops_authority_held(uuid, text)') is null then
    raise exception '0042 runs after 0041: the door and the trigger it replaces do not count the commands in flight yet'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── what the product reports ─────────────────────────────────────────────────────

create table if not exists public.ops_reports (
  server_id        uuid not null,
  org_id           uuid not null,
  revision         bigint not null check (revision >= 0),
  fact             text not null check (fact in ('intake_frozen', 'drained')),
  unknown_effects  integer,
  export           text,
  reported_at      timestamptz not null default now(),
  primary key (server_id, revision),
  -- A member a check compares with nothing is NULL, which a CHECK passes (CL-113): each is named outright.
  constraint ops_reports_shape check (
    (fact = 'intake_frozen' and unknown_effects is null and export is null)
    or (fact = 'drained' and unknown_effects is not null and unknown_effects >= 0
        and export is not null and export in ('verified', 'waived', 'missing'))
  ),
  constraint ops_reports_allocation foreign key (server_id, org_id)
    references public.ops_allocations (server_id, org_id) on delete restrict
);

comment on table public.ops_reports is
  'What the product reports of its part of a server''s handover, one report per revision of the server''s authority: '
  'its intake frozen, or its drain with the effects left unknown and the export. Written only through ops_report.';
comment on column public.ops_reports.unknown_effects is
  'Of a drain: how many effects of the work in flight the product could not settle. Any is a person''s to review.';
comment on column public.ops_reports.export is
  'Of a drain: the customer''s export verified, waived by the owner, or missing. A server is sealed on the first two.';

alter table public.ops_reports enable row level security;

revoke all on public.ops_reports from anon, authenticated, service_role, uwu_ops;
grant select on public.ops_reports to service_role, uwu_ops;

-- `uwu_ops` does not bypass row-level security: without a policy it would read no report at all.
drop policy if exists ops_reports_read_by_ops on public.ops_reports;
create policy ops_reports_read_by_ops on public.ops_reports for select to uwu_ops using (true);

-- ── the product's door ───────────────────────────────────────────────────────────

-- Report a fact of the server's handover, from the revision of its authority the product read. It answers `written`,
-- `stale` (the authority moved since) or `unadopted` (no such server in the journal under that organization), and
-- refuses a fact the server's stage does not await, which only a mistaken caller sends; a count or an export out of
-- shape is refused by the table's own check.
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
  insert into public.ops_reports (server_id, org_id, revision, fact, unknown_effects, export)
  values (p_server, p_org, v_revision, p_fact, p_unknown, p_export)
  on conflict (server_id, revision) do update
     set fact = excluded.fact, unknown_effects = excluded.unknown_effects, export = excluded.export, reported_at = now();
  return 'written';
end
$$;

-- ── the moves that stand on a report ─────────────────────────────────────────────

-- Why the journal holds a server back from moving from `p_from` to `p_to` at `p_revision`: `unreported` while the
-- move stands on a fact the product has not reported at that revision; null when it stands on none, or on one
-- reported. Only a report reaches a seal: the event that asks for it carries a count and an export this never reads.
-- One answer for the door and the row's trigger.
create or replace function public.ops_authority_unreported(p_server uuid, p_revision bigint, p_from text, p_to text)
returns text
language sql
stable
set search_path = ''
as $$
  select 'unreported'::text
   where case
           when p_from = 'handover_requested' and p_to = 'draining' then not exists (
             select 1 from public.ops_reports r
              where r.server_id = p_server and r.revision = p_revision and r.fact = 'intake_frozen')
           when p_from = 'draining' and p_to = 'sealed' then not exists (
             select 1 from public.ops_reports r
              where r.server_id = p_server and r.revision = p_revision and r.fact = 'drained'
                and r.unknown_effects = 0 and r.export in ('verified', 'waived'))
           when p_from = 'draining' and p_to = 'needs_review_draining' then not exists (
             select 1 from public.ops_reports r
              where r.server_id = p_server and r.revision = p_revision and r.fact = 'drained'
                and r.unknown_effects > 0)
           else false
         end;
$$;

-- 0041's door, with the report read before the count: it answers `moved`, `stale`, `unadopted`, `unreported` or
-- `unsettled`.
create or replace function public.ops_move(p_server uuid, p_seen bigint, p_event text, p_to text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org         uuid;
  v_stage       text;
  v_revision    bigint;
  v_generation  bigint;
  v_grows       smallint;
  v_held        text;
begin
  -- The allocation row first, as every door of the journal: a move waits for a reservation, a settle, a report or
  -- another move in flight, and is then judged against the revision, the report and the intents it left.
  select a.org_id, a.stage, a.revision, a.generation into v_org, v_stage, v_revision, v_generation
    from public.ops_allocations a
   where a.server_id = p_server
     for no key update;
  if not found then
    return 'unadopted';
  end if;
  if p_seen is distinct from v_revision then
    return 'stale';
  end if;
  select e.grows into v_grows
    from public.ops_authority_edges() e
   where e.from_stage = v_stage and e.event = p_event and e.to_stage = p_to;
  if not found then
    raise exception 'the diagram draws no move from % on % to %', v_stage, p_event, p_to
      using errcode = 'invalid_parameter_value';
  end if;
  v_held := coalesce(
    public.ops_authority_unreported(p_server, v_revision, v_stage, p_to),
    public.ops_authority_held(p_server, p_to));
  if v_held is not null then
    return v_held;
  end if;
  update public.ops_allocations a
     set stage = p_to, generation = a.generation + v_grows, revision = a.revision + 1
   where a.server_id = p_server;
  insert into public.ops_authority_moves (server_id, org_id, revision, event, from_stage, to_stage, generation)
  values (p_server, v_org, v_revision + 1, p_event, v_stage, p_to, v_generation + v_grows);
  return 'moved';
end
$$;

-- 0041's trigger, with the same report read after the arrow: the door has read it already, so only another hand meets
-- it, and that hand reports first, as the product would.
create or replace function public.ops_authority_moves_forward() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_held text;
begin
  if new.stage = old.stage and new.generation = old.generation and new.revision = old.revision then
    return new;
  end if;
  if new.revision = old.revision + 1 and exists (
       select 1 from public.ops_authority_edges() e
        where e.from_stage = old.stage and e.to_stage = new.stage and e.grows = new.generation - old.generation) then
    if public.ops_authority_unreported(old.server_id, old.revision, old.stage, new.stage) is not null then
      raise exception 'server %: % before the product reports what it stands on at revision %',
        old.server_id, new.stage, old.revision
        using errcode = 'check_violation';
    end if;
    v_held := public.ops_authority_held(old.server_id, new.stage);
    if v_held is null then
      return new;
    end if;
    raise exception 'server %: % while a command reserved for it may still reach its provider', old.server_id, new.stage
      using errcode = 'check_violation';
  end if;
  raise exception 'server %: the diagram draws no move from % (revision %, generation %) to % (revision %, generation %)',
    old.server_id, old.stage, old.revision, old.generation, new.stage, new.revision, new.generation
    using errcode = 'check_violation';
end
$$;

-- `create or replace` keeps the grants of 0039 to 0041; they are said again so this file reads whole. The report is
-- read only by the door and the trigger, which run as the tables' owner, and written only through the product's door,
-- which nobody but that owner calls yet.
revoke execute on function
  public.ops_report(uuid, uuid, bigint, text, integer, text),
  public.ops_authority_unreported(uuid, bigint, text, text),
  public.ops_authority_held(uuid, text),
  public.ops_move(uuid, bigint, text, text),
  public.ops_authority_moves_forward()
from public, anon, authenticated, service_role;

grant execute on function public.ops_move(uuid, bigint, text, text) to uwu_ops;

commit;
