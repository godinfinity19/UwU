-- ============================================================================
-- 0039: who holds each server Rust Ops manages, kept beside its generation (ADR-182, W-220).
--
-- A server is managed by the company or by its customer, and between the two it passes through the stages of the
-- plan's diagram (`NewVisionRust/MASTER-PLAN.md` §6, "Take Full Control" and "Restore Managed Mode"). Rust Ops'
-- machine (`runtime/ops/src/authority.rs`) draws that diagram; this keeps where each server stands on it, in the
-- canonical database the plan names, on the same row as its generation (0033), so a move and a reservation take turns
-- on one lock:
--   · `stage` is one of the diagram's fourteen, and every server starts managed;
--   · `revision` is the version of the whole authority: every move takes the next one, from the revision its caller
--     saw (compare-and-set), so of two callers who read the same revision one moves and the other is told `stale`;
--   · the generation grows where the diagram grows it: when intake freezes, when the company's access is revoked,
--     when a handover is cancelled before that point, when a return is called off before its reinstall, and when a
--     restored server is resumed; a reservation under the generation before is then refused by 0033's own fence;
--   · even the tables' owner, writing by hand, cannot take the revision back or change the stage or the generation
--     without a new revision; an advance outside the diagram (`ops_advance`, 0033) takes a new revision too.
-- The diagram itself is `ops_authority_edges()`, the same moves Rust Ops' machine is tested against
-- (`runtime/ops/tests/contract/authority/moves.txt`, read by both suites). The one door, `ops_move`, checks only the
-- diagram's shape: what an event carries (a drain's unknown effects, its export) is checked by the machine before the
-- door is called, and the records that would let the door check them come with W-220's second half.
--
-- Who holds it: Rust Ops moves a server, as `uwu_ops`, through `ops_move` alone, and reads every move; the server
-- reads the stage and the moves and moves nothing. The owner's own asks (take full control, restore, resume) reach
-- Rust Ops through a door of their own, with a fresh sign-in, in W-220's second half; until then nothing moves a
-- server but Rust Ops, which runs nowhere yet. Every move is kept for good, under the server's allocation. No key a
-- page or the anonymous visitor holds reaches any of it.
--
-- Expand only: two columns with defaults, a table, three functions and an advance that also takes a revision.
-- Undo:
--   drop function public.ops_move(uuid, bigint, text, text); drop table public.ops_authority_moves;
--   drop function public.ops_authority_edges();
--   drop trigger trg_ops_authority_moves_forward on public.ops_allocations;
--   drop function public.ops_authority_moves_forward();
--   (and `ops_advance` back to 0033's body, before the columns go)
--   alter table public.ops_allocations drop column revision, drop column stage;
-- ============================================================================

begin;

-- ── where each server stands ─────────────────────────────────────────────────────

alter table public.ops_allocations
  add column if not exists stage text not null default 'managed',
  add column if not exists revision bigint not null default 0;

alter table public.ops_allocations drop constraint if exists ops_allocations_stage;
alter table public.ops_allocations add constraint ops_allocations_stage check (stage in (
  'managed', 'handover_requested', 'draining', 'sealed', 'customer_setup', 'self_managed', 'restore_approved',
  'rebuilding', 'verifying', 'ready_paused', 'needs_review_draining', 'needs_review_customer_setup',
  'needs_review_rebuilding', 'needs_review_verifying'
));

alter table public.ops_allocations drop constraint if exists ops_allocations_revision;
alter table public.ops_allocations add constraint ops_allocations_revision check (revision >= 0);

comment on column public.ops_allocations.stage is
  'Where the server stands on the plan''s diagram of who holds it; moved only through ops_move.';
comment on column public.ops_allocations.revision is
  'The version of the server''s authority: every move takes the next one, from the revision its caller saw.';

create or replace function public.ops_authority_moves_forward() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.revision < old.revision then
    raise exception 'the authority of server % may not go back from revision % to %', old.server_id, old.revision, new.revision
      using errcode = 'check_violation';
  end if;
  if new.revision = old.revision
     and (new.stage is distinct from old.stage or new.generation is distinct from old.generation) then
    raise exception 'the authority of server % moves only with a new revision', old.server_id
      using errcode = 'check_violation';
  end if;
  return new;
end
$$;

drop trigger if exists trg_ops_authority_moves_forward on public.ops_allocations;
create trigger trg_ops_authority_moves_forward
  before update on public.ops_allocations
  for each row execute function public.ops_authority_moves_forward();

-- An advance outside the diagram (0033) is a move of the authority too: it takes the next revision.
create or replace function public.ops_advance(p_server uuid, p_seen bigint) returns bigint
language sql
security definer
set search_path = ''
as $$
  update public.ops_allocations a set generation = a.generation + 1, revision = a.revision + 1
   where a.server_id = p_server and a.generation = p_seen
  returning a.generation;
$$;

-- ── the diagram ──────────────────────────────────────────────────────────────────

-- Each move the plan draws: the stage before, the event, the stage after and how much the generation grows. A
-- drain leads to `sealed` or to a review, by what it reports; the machine decides which.
create or replace function public.ops_authority_edges()
returns table (from_stage text, event text, to_stage text, grows smallint)
language sql
immutable
set search_path = ''
as $$
  values
    ('managed', 'request_handover', 'handover_requested', 0::smallint),
    ('handover_requested', 'intake_frozen', 'draining', 1::smallint),
    ('draining', 'drained', 'sealed', 0::smallint),
    ('draining', 'drained', 'needs_review_draining', 0::smallint),
    ('sealed', 'access_revoked', 'customer_setup', 1::smallint),
    ('customer_setup', 'customer_host_verified', 'self_managed', 0::smallint),
    ('customer_setup', 'setup_failed', 'needs_review_customer_setup', 0::smallint),
    ('self_managed', 'approve_restore', 'restore_approved', 0::smallint),
    ('restore_approved', 'reinstall_submitted', 'rebuilding', 0::smallint),
    ('rebuilding', 'reinstall_verified', 'verifying', 0::smallint),
    ('rebuilding', 'rebuild_failed', 'needs_review_rebuilding', 0::smallint),
    ('verifying', 'restored', 'ready_paused', 0::smallint),
    ('verifying', 'restore_failed', 'needs_review_verifying', 0::smallint),
    ('ready_paused', 'resume', 'managed', 1::smallint),
    ('needs_review_draining', 'resume_from_review', 'draining', 0::smallint),
    ('needs_review_customer_setup', 'resume_from_review', 'customer_setup', 0::smallint),
    ('needs_review_rebuilding', 'resume_from_review', 'rebuilding', 0::smallint),
    ('needs_review_verifying', 'resume_from_review', 'verifying', 0::smallint),
    ('handover_requested', 'cancel', 'managed', 1::smallint),
    ('draining', 'cancel', 'managed', 1::smallint),
    ('sealed', 'cancel', 'managed', 1::smallint),
    ('needs_review_draining', 'cancel', 'managed', 1::smallint),
    ('restore_approved', 'cancel', 'self_managed', 1::smallint)
$$;

-- ── every move, kept ─────────────────────────────────────────────────────────────

create table if not exists public.ops_authority_moves (
  server_id   uuid not null,
  org_id      uuid not null,
  revision    bigint not null check (revision >= 1),
  event       text not null,
  from_stage  text not null,
  to_stage    text not null,
  generation  bigint not null check (generation >= 1),
  moved_at    timestamptz not null default now(),
  primary key (server_id, revision),
  constraint ops_authority_moves_allocation foreign key (server_id, org_id)
    references public.ops_allocations (server_id, org_id) on delete restrict
);

comment on table public.ops_authority_moves is
  'Every move of who holds a server Rust Ops manages: the revision it took, the event, the stages and the generation.';

alter table public.ops_authority_moves enable row level security;

revoke all on public.ops_authority_moves from anon, authenticated, service_role, uwu_ops;
grant select on public.ops_authority_moves to service_role, uwu_ops;

-- `uwu_ops` does not bypass row-level security: without a policy it would read no move at all.
drop policy if exists ops_authority_moves_read_by_ops on public.ops_authority_moves;
create policy ops_authority_moves_read_by_ops on public.ops_authority_moves for select to uwu_ops using (true);

-- ── the door ─────────────────────────────────────────────────────────────────────

-- Move a server along the diagram, from the revision the caller saw. It answers `moved`, `stale` (the authority's
-- revision is not the one the caller saw) or `unadopted` (no such server in the journal), and refuses a move the
-- diagram does not draw from where the server stands, which only a mistaken caller sends.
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
begin
  -- The allocation row first, as every door of the journal: a move waits for a reservation, a settle or another move
  -- in flight, and is then judged against the revision it left.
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
  update public.ops_allocations a
     set stage = p_to, generation = a.generation + v_grows, revision = a.revision + 1
   where a.server_id = p_server;
  insert into public.ops_authority_moves (server_id, org_id, revision, event, from_stage, to_stage, generation)
  values (p_server, v_org, v_revision + 1, p_event, v_stage, p_to, v_generation + v_grows);
  return 'moved';
end
$$;

revoke execute on function
  public.ops_move(uuid, bigint, text, text),
  public.ops_authority_edges(),
  public.ops_authority_moves_forward()
from public, anon, authenticated, service_role;

-- `create or replace` keeps 0033's grants on the advance; they are said again so this file reads whole.
revoke execute on function public.ops_advance(uuid, bigint) from public, anon, authenticated, service_role;

grant execute on function public.ops_move(uuid, bigint, text, text), public.ops_advance(uuid, bigint) to uwu_ops;

commit;
