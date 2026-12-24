-- ============================================================================
-- 0040: who holds a server moves only along the diagram, whoever writes it (W-256, ADR-197).
--
-- 0039 keeps who holds each server Rust Ops manages and moves it through one door, `ops_move`, along the plan's
-- diagram (`ops_authority_edges()`). Two writers could still move it outside the diagram:
--   · `ops_advance` (0033) grew a server's generation where it stood: a fresh authority that no handover made. Nothing
--     calls it any more: Rust Ops has no door to it, and every test retires a generation through the diagram
--     (W-256's first half). It goes, and with it Rust Ops' last way to grow a generation the diagram does not grow.
--   · the tables' owner, writing by hand, could set any stage and grow the generation, with a new revision. The trigger
--     on the allocations now takes a change of who holds a server only as one arrow of the diagram: from the stage
--     before to the stage after, the generation grown by that arrow's growth, the revision by one. The door's moves
--     and the owner's hand are judged alike. Each pair of stages has one arrow at most, so the trigger needs no event
--     to judge a move.
-- The owner's hand along an arrow stays a last resort, and the door does not keep it: the revision it took is missing
-- from `ops_authority_moves`. Every stage reaches every other along the arrows, so the hand keeps its reach and loses
-- only the skips. An adoption (`ops_adopt`, an insert) is not a move, and an update that moves nothing passes. Only
-- the tables' owner writes the row, by hand or through the door, which runs as the owner, so the trigger reads the
-- diagram with the owner's rights.
--
-- Contract: a function dropped and a trigger's body replaced; no column, table or row changes.
-- Undo:
--   `ops_authority_moves_forward()` back to 0039's body (refuse a revision that falls, and a stage or a generation
--   changed without a new revision); `ops_advance` back with 0039's body, its execute revoked from public, anon,
--   authenticated and service_role and granted to uwu_ops.
-- ============================================================================

begin;

-- 0040 changes what 0039 made. Run before it, every statement here would pass, and 0039 would then bring back
-- `ops_advance` and its own trigger body; that order is refused here, out loud.
do $$
begin
  if to_regprocedure('public.ops_authority_edges()') is null then
    raise exception '0040 runs after 0039: public.ops_authority_edges() is not there'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

drop function if exists public.ops_advance(uuid, bigint);

create or replace function public.ops_authority_moves_forward() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.stage = old.stage and new.generation = old.generation and new.revision = old.revision then
    return new;
  end if;
  if new.revision = old.revision + 1 and exists (
       select 1 from public.ops_authority_edges() e
        where e.from_stage = old.stage and e.to_stage = new.stage and e.grows = new.generation - old.generation) then
    return new;
  end if;
  raise exception 'server %: the diagram draws no move from % (revision %, generation %) to % (revision %, generation %)',
    old.server_id, old.stage, old.revision, old.generation, new.stage, new.revision, new.generation
    using errcode = 'check_violation';
end
$$;

-- `create or replace` keeps 0039's grants on the trigger's function; they are said again so this file reads whole.
revoke execute on function public.ops_authority_moves_forward() from public, anon, authenticated, service_role;

commit;
