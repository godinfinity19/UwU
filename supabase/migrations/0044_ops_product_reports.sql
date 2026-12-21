-- ============================================================================
-- 0044: the product reports its own part of a handover, and a drain never counts under the starts the journal itself
-- has not settled (ADR-199, W-220 (٣), W-259).
--
-- Until now nothing but the tables' owner could call `ops_report`. The product's server is granted it here, for the
-- step that freezes its intake and for the drain after it:
--   · the grant is the server's alone. Rust Ops moves a server on what the product reports, so it never writes the
--     report it reads (ADR-198), and no page or visitor does;
--   · a drain that counts fewer unknown effects than the server has starts left in `ops_starts` is refused, and
--     nothing is written: a server is sealed on a count of none, and that count came from its caller alone while the
--     journal held the starts nobody could say anything of. The product may count more than the journal knows of.
-- A start left at a drain is a person's or the product's to settle: none is on its way, since the freeze waited for
-- them, and none is allowed at that stage, so the number can only fall while the report is written.
--
-- Expand only: one body replaced, one grant.
-- Undo: `ops_report` back to 0043's body, then
--   revoke execute on function public.ops_report(uuid, uuid, bigint, text, integer, text) from service_role;
-- ============================================================================

begin;

-- 0044 replaces 0043's body of `ops_report`. Run before 0043, 0043 would then put back a body that counts nothing and
-- take the grant away; that order is refused here, out loud.
do $$
begin
  if to_regclass('public.ops_starts') is null then
    raise exception '0044 runs after 0043: the starts a drain is counted against are not kept yet'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- 0043's door, with a drain's count held to the journal's own: it answers `written`, `starting`, `stale` or
-- `unadopted`.
create or replace function public.ops_report(
  p_server uuid, p_org uuid, p_seen bigint, p_fact text, p_unknown integer, p_export text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage      text;
  v_revision   bigint;
  v_unsettled  bigint;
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
  if p_fact = 'drained' then
    select count(*) into v_unsettled from public.ops_starts s where s.server_id = p_server;
    -- `greatest` reads a missing count as none; a count out of shape is the table's own check to refuse.
    if v_unsettled > greatest(p_unknown, 0) then
      raise exception 'server %: a drain counts % unknown, and the journal holds % starts nobody has settled',
        p_server, coalesce(p_unknown, 0), v_unsettled
        using errcode = 'invalid_parameter_value';
    end if;
  end if;
  insert into public.ops_reports (server_id, org_id, revision, fact, unknown_effects, export)
  values (p_server, p_org, v_revision, p_fact, p_unknown, p_export)
  on conflict (server_id, revision) do update
     set fact = excluded.fact, unknown_effects = excluded.unknown_effects, export = excluded.export, reported_at = now();
  return 'written';
end
$$;

-- `create or replace` keeps the grants of the door it replaces; they are said again so this file reads whole.
revoke execute on function public.ops_report(uuid, uuid, bigint, text, integer, text)
from public, anon, authenticated, service_role, uwu_ops;

grant execute on function public.ops_report(uuid, uuid, bigint, text, integer, text) to service_role;

commit;
