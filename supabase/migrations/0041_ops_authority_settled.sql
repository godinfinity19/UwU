-- ============================================================================
-- 0041: a server is sealed for its customer, and handed to them, only once every command reserved for it has
-- settled (W-257's first half, ADR-197).
--
-- `drained` leads to `sealed` or to a person's review, by what the drain left unknown, and until now the door took
-- its caller's word for which (0039): a bug in Rust Ops, or a forged call as `uwu_ops`, could seal a server while one
-- of its own commands to the provider was still `reserved` or `unknown`, and the move after hands Root over. The
-- journal holds those commands itself (`ops_intents`, 0033), so the door counts them instead of believing a count:
--   · `ops_move` answers `unsettled`, and moves nothing, when a server would enter `sealed` or `customer_setup`
--     while any intent of it is `reserved` or `unknown`, whatever its generation or command; a drain that goes to a
--     person, or back to the company, is never held;
--   · the row's trigger refuses the same move by any other hand, the owner's included: the owner writes how the
--     command ended first, on the command's own row, then moves the server.
-- Entering `customer_setup` is held as well as the seal: 0033 fences a reservation by its generation, and the seal
-- grows none, so a command reserved after the seal is caught before the company's access is revoked.
-- The count is read after the allocation's lock, which every door of the journal takes first (0033), in a statement
-- of its own, at Read Committed, as every caller of the journal runs: a seal that waited for a reservation sees it.
--
-- The export, W-257's other half, is recorded with the drain's own step (W-220 (٣)).
--
-- Expand only: a function, and two bodies replaced.
-- Undo: `ops_move` back to 0039's body and `ops_authority_moves_forward` to 0040's, then
--   drop function public.ops_authority_held(uuid, text);
-- ============================================================================

begin;

-- 0041 replaces 0040's trigger body. Run before 0040, 0040 would then put back a body that counts nothing; that
-- order is refused here, out loud.
do $$
begin
  if to_regprocedure('public.ops_authority_edges()') is null
     or to_regprocedure('public.ops_advance(uuid, bigint)') is not null then
    raise exception '0041 runs after 0040: the diagram is not there, or 0033''s advance still is'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- Why the journal holds a server back from `p_to`, though the diagram draws the move: `unsettled` while a command
-- reserved for the server may still reach its provider and the server would be sealed or handed to its customer;
-- null when nothing holds it. One answer for the door and the row's trigger.
create or replace function public.ops_authority_held(p_server uuid, p_to text) returns text
language sql
stable
set search_path = ''
as $$
  select 'unsettled'::text
   where p_to in ('sealed', 'customer_setup')
     and exists (
       select 1 from public.ops_intents i
        where i.server_id = p_server and i.outcome in ('reserved', 'unknown'));
$$;

-- 0039's door, with the count before the move: it answers `moved`, `stale`, `unadopted` or `unsettled`.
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
  -- The allocation row first, as every door of the journal: a move waits for a reservation, a settle or another move
  -- in flight, and is then judged against the revision it left and the intents it left.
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
  v_held := public.ops_authority_held(p_server, p_to);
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

-- 0040's trigger, with the same count after the arrow: the door has counted already, so only another hand meets it.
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

-- `create or replace` keeps the grants of 0039 and 0040; they are said again so this file reads whole. The count is
-- read only by the door and the trigger, which run as the tables' owner.
revoke execute on function
  public.ops_authority_held(uuid, text),
  public.ops_move(uuid, bigint, text, text),
  public.ops_authority_moves_forward()
from public, anon, authenticated, service_role;

grant execute on function public.ops_move(uuid, bigint, text, text) to uwu_ops;

commit;
