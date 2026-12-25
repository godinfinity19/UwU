-- ============================================================================
-- 0054: a release its host will not apply is known, and why (W-321, ADR-227).
--
-- 0053 keeps how a release ended on its host, in one of three words that are all said of a release that was begun. One
-- the host will not begin at all (signed with a key it does not know, past its time, for a newer agent) had no word: it
-- was offered at every ask and refused at each, in that host's own log and nowhere else. Now its host says so:
--   · `refused` is a fourth word of `ended`, and `refusal` keeps why, a word of the agent's own closed list
--     (`Reason`, `runtime/agent/src/ask.rs`). The row itself holds that neither stands without the other;
--   · `ops_release_refuse` is the door it is said at, as `ops_release_report` is for the other three. The first word
--     stands, whichever door it came by.
-- What 0053 asks of a release's end is that there is none yet (it is offered) or that it is `healthy` (it is gone back
-- to, and a server that comes back stands on it), so a refused one is none of these, and no body changes here.
--
-- Expand only: a column, a check made wider, a check and a function. Nothing calls the function while `OPS_AGENT_DOOR`
-- is unset.
-- Undo, while no release is kept as refused:
--   drop function public.ops_release_refuse(text, bigint, text);
--   alter table public.ops_releases drop constraint ops_releases_refused_why, drop column refusal,
--     drop constraint ops_releases_ended_check,
--     add constraint ops_releases_ended_check check (ended in ('healthy', 'rolled_back', 'stuck'));
-- ============================================================================

begin;

-- ── why it was refused ───────────────────────────────────────────────────────────

alter table public.ops_releases add column if not exists refusal text;

alter table public.ops_releases drop constraint if exists ops_releases_ended_check;
alter table public.ops_releases add constraint ops_releases_ended_check
  check (ended in ('healthy', 'rolled_back', 'stuck', 'refused'));

-- A check passes on null, so a refusal with no reason is said to be false by name.
alter table public.ops_releases drop constraint if exists ops_releases_refused_why;
alter table public.ops_releases add constraint ops_releases_refused_why check (
  case when ended = 'refused' then coalesce(refusal in (
    'unsigned', 'malformed', 'other_server', 'other_generation', 'incompatible', 'other_artifact',
    'superseded', 'expired', 'valid_too_long', 'no_way_back', 'unexplained_journal'), false)
  else refusal is null end);

comment on table public.ops_releases is
  'What each managed server is to run, one number a row: given, then the signed release kept under it, then how it ended '
  'on its host. Written only through ops_release_reserve, ops_release_keep, ops_release_report and ops_release_refuse.';
comment on column public.ops_releases.refusal is
  'Why its host would not apply it, in the agent''s own word. Null for a release that ended any other way.';

-- ── the host says it ─────────────────────────────────────────────────────────────

-- A release the host that is in will not apply, and why. The verdicts are `ops_release_report`'s: `written` (now, or
-- already and the same), `settled` (another word stands), `unknown`, or `refused` for a host that is not in. A reason
-- that is not of the list is the table's to turn away.
create or replace function public.ops_release_refuse(p_key text, p_sequence bigint, p_refusal text)
returns table (verdict text, generation bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_server      uuid;
  v_generation  bigint;
  v_ended       text;
  v_refusal     text;
begin
  select g.server_id into v_server from public.ops_agents g where g.public_key = p_key;
  -- The allocation row first, as every door of the journal: a host being turned away is waited for, then read again.
  select a.generation into v_generation
    from public.ops_allocations a where a.server_id = v_server for no key update;
  if not exists (select 1 from public.ops_agents g where g.public_key = p_key and g.ended_at is null) then
    return query select 'refused'::text, null::bigint;
    return;
  end if;
  select r.ended, r.refusal into v_ended, v_refusal
    from public.ops_releases r
   where r.server_id = v_server and r.sequence = p_sequence and r.generation = v_generation and r.kept_at is not null;
  if not found then
    return query select 'unknown'::text, v_generation;
    return;
  end if;
  if v_ended is null then
    update public.ops_releases r set ended = 'refused', refusal = p_refusal, reported_at = clock_timestamp()
     where r.server_id = v_server and r.sequence = p_sequence;
    v_refusal := p_refusal;
  end if;
  -- a release that ended any other way has no refusal, so its word is never this one
  return query select case when v_refusal = p_refusal then 'written' else 'settled' end, v_generation;
end
$$;

revoke execute on function public.ops_release_refuse(text, bigint, text)
from public, anon, authenticated, service_role, uwu_ops;
grant execute on function public.ops_release_refuse(text, bigint, text) to service_role;

commit;
