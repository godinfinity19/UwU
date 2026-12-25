-- ============================================================================
-- 0054: a release its host never began is known, and why (W-321, ADR-227).
--
-- 0053 keeps how a release ended on its host, in one of three words that are all said of a release that was begun. One
-- the host will not begin at all (signed with a key it does not know, past its time, of images nobody can bring) had no
-- word: it was offered at every ask and refused at each, in that host's own log and nowhere else. Now its host says so:
--   · `refused` is a fourth word of `ended`, and `refusal` keeps why, a word of the agent's own closed list
--     (`Reason`, `runtime/agent/src/ask.rs`). The row itself holds that neither stands without the other;
--   · `ops_release_refuse` is the door it is said at, as `ops_release_report` is for the other three. The first word
--     stands, whichever door it came by.
-- And a release that would stop a component in the middle of its customer's work is offered once that work is over
-- (`app/src/lib/ops/agent-door.ts`). When it never is, the release is put off, and nothing was run over:
--   · `customer_busy` is a fifth word of `ended`, the product's own and no host's: `ops_release_put_off` writes it;
--   · `over_work` is the operator's word, given as a release is issued (`ops_release_keep_over_work`), that this one is
--     offered whatever its customer is doing. No clock ever says it;
--   · `unheard_since` is since when that customer's engine has said nothing to the product that asks it, which
--     `ops_release_unheard` keeps: one answer missed is not the word that nothing runs, and a silence that lasts may be.
-- And a release is told to go back to one its host still has, or to none, so that one that ended badly closes no road:
--   · `ops_release_reserve` named the last healthy one of the present generation. A handover called off and a return that
--     is over each issue the next generation over a disk nobody touched, and the first release after either had no way
--     back. It names the last healthy one since that disk was emptied, by a reinstall a provider took;
--   · `way_back` keeps what it named. A host that refuses a release for that (`no_way_back`) holds less than was heard of
--     it, as after a snapshot was put back, and would refuse every later one the same: what it refused is named no more;
--   · a host was heard of the present generation's releases alone. One it was busy with as its customer asked for the
--     server ends under the next generation, and how was lost: the release after it named an older one to go back to and
--     was refused for it, and the one after that had none. Both doors a host speaks at (`ops_release_report` was 0053's)
--     hear it of every release kept since it was let in.
-- What 0053 asks of a release's end is that there is none yet (it is offered) or that it is `healthy` (it is gone back
-- to, and a server that comes back stands on it), so one of the new two is none of these, and no other body changes.
--
-- Expand only: four columns, a check made wider, a check, four functions, and two bodies replaced. Nothing calls them
-- while `OPS_AGENT_DOOR` is unset and Rust Ops has no release key. It may run again, and a lock that is not free within
-- five seconds ends it with nothing applied. So it is with the undo, which ends the same way while a release is kept as
-- refused or put off: 0053 has no word for either.
-- Undo:
--   begin;
--   set local lock_timeout = '5s';
--   drop function public.ops_release_refuse(text, bigint, text), public.ops_release_put_off(uuid, bigint),
--     public.ops_release_keep_over_work(uuid, bigint, bigint, text, text, text),
--     public.ops_release_unheard(uuid, bigint, boolean);
--   alter table public.ops_releases drop constraint ops_releases_refused_why, drop column refusal, drop column over_work,
--     drop column way_back, drop column unheard_since, drop constraint ops_releases_ended_check,
--     add constraint ops_releases_ended_check check (ended in ('healthy', 'rolled_back', 'stuck'));
--   comment on table public.ops_releases is
--     'What each managed server is to run, one number a row: given, then the signed release kept under it, then how it ended '
--     'on its host. Written only through ops_release_reserve, ops_release_keep and ops_release_report.';
--   comment on column public.ops_releases.ended is
--     'How it ended, as the host that was in then said it. Null until that host says.';
--   create or replace function public.ops_release_report(p_key text, p_sequence bigint, p_ended text)
--   returns table (verdict text, generation bigint)
--   language plpgsql
--   security definer
--   set search_path = ''
--   as $$
--   declare
--     v_server      uuid;
--     v_generation  bigint;
--     v_ended       text;
--   begin
--     if p_ended is null or p_ended not in ('healthy', 'rolled_back', 'stuck') then
--       raise exception 'a release ends healthy, rolled_back or stuck, not %', coalesce(p_ended, 'null')
--         using errcode = 'invalid_parameter_value';
--     end if;
--     select g.server_id into v_server from public.ops_agents g where g.public_key = p_key;
--     -- The allocation row first, as every door of the journal: a host being turned away is waited for, then read again.
--     select a.generation into v_generation
--       from public.ops_allocations a where a.server_id = v_server for no key update;
--     if not exists (select 1 from public.ops_agents g where g.public_key = p_key and g.ended_at is null) then
--       return query select 'refused'::text, null::bigint;
--       return;
--     end if;
--     select r.ended into v_ended
--       from public.ops_releases r
--      where r.server_id = v_server and r.sequence = p_sequence and r.generation = v_generation and r.kept_at is not null;
--     if not found then
--       return query select 'unknown'::text, v_generation;
--       return;
--     end if;
--     if v_ended is null then
--       update public.ops_releases r set ended = p_ended, reported_at = clock_timestamp()
--        where r.server_id = v_server and r.sequence = p_sequence;
--     end if;
--     return query select case when coalesce(v_ended, p_ended) = p_ended then 'written' else 'settled' end, v_generation;
--   end
--   $$;
--   create or replace function public.ops_release_reserve(p_server uuid, p_generation bigint)
--   returns table (verdict text, sequence bigint, healthy bigint)
--   language plpgsql
--   security definer
--   set search_path = ''
--   as $$
--   declare
--     v_org         uuid;
--     v_generation  bigint;
--     v_stage       text;
--     v_sequence    bigint;
--     v_healthy     bigint;
--   begin
--     -- The allocation row first, as every door of the journal: two signers wait for each other here, and the second reads
--     -- the number the first was given.
--     select a.org_id, a.generation, a.stage into v_org, v_generation, v_stage
--       from public.ops_allocations a where a.server_id = p_server for no key update;
--     if not found then
--       return query select 'unadopted'::text, null::bigint, null::bigint;
--       return;
--     end if;
--     if p_generation is distinct from v_generation then
--       return query select 'stale'::text, null::bigint, null::bigint;
--       return;
--     end if;
--     if not public.ops_takes_releases(v_stage) then
--       return query select 'held'::text, null::bigint, null::bigint;
--       return;
--     end if;
--     select coalesce(max(r.sequence), 0) + 1,
--            max(r.sequence) filter (where r.generation = v_generation and r.ended = 'healthy')
--       into v_sequence, v_healthy
--       from public.ops_releases r where r.server_id = p_server;
--     insert into public.ops_releases (server_id, org_id, sequence, generation)
--     values (p_server, v_org, v_sequence, v_generation);
--     return query select 'reserved'::text, v_sequence, v_healthy;
--   end
--   $$;
--   commit;
-- ============================================================================

begin;

set local lock_timeout = '5s';

-- ── why it was not begun ─────────────────────────────────────────────────────────

alter table public.ops_releases add column if not exists refusal text;
alter table public.ops_releases add column if not exists over_work boolean not null default false;
alter table public.ops_releases add column if not exists way_back bigint;
alter table public.ops_releases add column if not exists unheard_since timestamptz;

alter table public.ops_releases drop constraint if exists ops_releases_ended_check;
alter table public.ops_releases add constraint ops_releases_ended_check
  check (ended in ('healthy', 'rolled_back', 'stuck', 'refused', 'customer_busy'));

-- A check passes on null, so a refusal with no reason is said to be false by name.
alter table public.ops_releases drop constraint if exists ops_releases_refused_why;
alter table public.ops_releases add constraint ops_releases_refused_why check (
  case when ended = 'refused' then coalesce(refusal in (
    'unsigned', 'malformed', 'other_server', 'other_generation', 'incompatible', 'other_artifact',
    'superseded', 'expired', 'valid_too_long', 'no_way_back', 'unexplained_journal', 'no_images'), false)
  else refusal is null end);

comment on table public.ops_releases is
  'What each managed server is to run, one number a row: given, then the signed release kept under it, then how it ended. '
  'Written only through ops_release_reserve, ops_release_keep and ops_release_keep_over_work by its issuer, and through '
  'ops_release_report, ops_release_refuse, ops_release_put_off and ops_release_unheard by the product.';
comment on column public.ops_releases.ended is
  'How it ended, as the host that was in then said it, or customer_busy: the product put it off, since the work of the '
  'server''s customer never came to an end. Null until either.';
comment on column public.ops_releases.over_work is
  'Whether its operator chose, as it was issued, that it is offered whatever work of the customer''s it stops.';
comment on column public.ops_releases.unheard_since is
  'Since when the engine of the server''s customer has said nothing, as the product asked it whether the release may be '
  'offered. Null while it answers, and for a release it was never asked for.';
comment on column public.ops_releases.way_back is
  'The number of the release it was told to go back to if it did not take, as its own was given. Null for none.';
comment on column public.ops_releases.refusal is
  'Why its host would not apply it, in the agent''s own word. Null for a release that ended any other way.';

-- ── the host says it ─────────────────────────────────────────────────────────────

-- 0053's door and its answers, for every release kept since the host that speaks was let in: a freeze, a handover called
-- off and a resume each issue the next generation over a host that may be busy with a release of the one before. None is
-- offered again for it: what is offered is the present generation's.
create or replace function public.ops_release_report(p_key text, p_sequence bigint, p_ended text)
returns table (verdict text, generation bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_server      uuid;
  v_since       bigint;
  v_generation  bigint;
  v_ended       text;
begin
  if p_ended is null or p_ended not in ('healthy', 'rolled_back', 'stuck') then
    raise exception 'a release ends healthy, rolled_back or stuck, not %', coalesce(p_ended, 'null')
      using errcode = 'invalid_parameter_value';
  end if;
  select g.server_id, g.generation into v_server, v_since from public.ops_agents g where g.public_key = p_key;
  -- The allocation row first, as every door of the journal: a host being turned away is waited for, then read again.
  select a.generation into v_generation
    from public.ops_allocations a where a.server_id = v_server for no key update;
  if not exists (select 1 from public.ops_agents g where g.public_key = p_key and g.ended_at is null) then
    return query select 'refused'::text, null::bigint;
    return;
  end if;
  select r.ended into v_ended
    from public.ops_releases r
   where r.server_id = v_server and r.sequence = p_sequence and r.generation >= v_since and r.kept_at is not null;
  if not found then
    return query select 'unknown'::text, v_generation;
    return;
  end if;
  if v_ended is null then
    update public.ops_releases r set ended = p_ended, reported_at = clock_timestamp()
     where r.server_id = v_server and r.sequence = p_sequence;
  end if;
  return query select case when coalesce(v_ended, p_ended) = p_ended then 'written' else 'settled' end, v_generation;
end
$$;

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
  v_since       bigint;
  v_generation  bigint;
  v_ended       text;
  v_refusal     text;
begin
  select g.server_id, g.generation into v_server, v_since from public.ops_agents g where g.public_key = p_key;
  -- The allocation row first, as every door of the journal: a host being turned away is waited for, then read again.
  select a.generation into v_generation
    from public.ops_allocations a where a.server_id = v_server for no key update;
  if not exists (select 1 from public.ops_agents g where g.public_key = p_key and g.ended_at is null) then
    return query select 'refused'::text, null::bigint;
    return;
  end if;
  select r.ended, r.refusal into v_ended, v_refusal
    from public.ops_releases r
   where r.server_id = v_server and r.sequence = p_sequence and r.generation >= v_since and r.kept_at is not null;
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

revoke execute on function
  public.ops_release_report(text, bigint, text),
  public.ops_release_refuse(text, bigint, text)
from public, anon, authenticated, service_role, uwu_ops;
grant execute on function
  public.ops_release_report(text, bigint, text),
  public.ops_release_refuse(text, bigint, text)
to service_role;

-- ── the product puts it off ──────────────────────────────────────────────────────

-- A release that waited for its customer's work as long as it may, and never was offered: `written` (now, or already);
-- `settled` (another word stands); `unknown` (no release kept under the server's present generation has that number).
-- How long that is, the product says, whose clock and whose work it is.
create or replace function public.ops_release_put_off(p_server uuid, p_sequence bigint) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_generation  bigint;
  v_ended       text;
begin
  -- The allocation row first, as every door of the journal: a host's report under way is waited for, and stands.
  select a.generation into v_generation
    from public.ops_allocations a where a.server_id = p_server for no key update;
  select r.ended into v_ended
    from public.ops_releases r
   where r.server_id = p_server and r.sequence = p_sequence and r.generation = v_generation and r.kept_at is not null;
  if not found then
    return 'unknown';
  end if;
  if v_ended is null then
    update public.ops_releases r set ended = 'customer_busy', reported_at = clock_timestamp()
     where r.server_id = p_server and r.sequence = p_sequence;
    v_ended := 'customer_busy';
  end if;
  return case when v_ended = 'customer_busy' then 'written' else 'settled' end;
end
$$;

-- Whether that customer's engine had anything to say of its work, asked while the release waits: the first silence is kept
-- until it answers, so the product can tell one answer missed from an engine that is gone. It is kept of a release that
-- is offered now, and of no other.
create or replace function public.ops_release_unheard(p_server uuid, p_sequence bigint, p_unheard boolean) returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_generation  bigint;
begin
  -- The allocation row first, as every door of the journal.
  select a.generation into v_generation
    from public.ops_allocations a where a.server_id = p_server for no key update;
  update public.ops_releases r
     set unheard_since = case when p_unheard then coalesce(r.unheard_since, clock_timestamp()) end
   where r.server_id = p_server and r.sequence = p_sequence and r.generation = v_generation
     and r.ended is null and r.kept_at is not null;
end
$$;

-- ── its operator lets it run over the work ───────────────────────────────────────

-- `ops_release_keep`, with the operator's word beside what was signed. The answers are its own.
create or replace function public.ops_release_keep_over_work(
  p_server uuid, p_generation bigint, p_sequence bigint, p_manifest text, p_signature text, p_artifact text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_verdict  text := public.ops_release_keep(p_server, p_generation, p_sequence, p_manifest, p_signature, p_artifact);
begin
  if v_verdict = 'kept' then
    update public.ops_releases r set over_work = true where r.server_id = p_server and r.sequence = p_sequence;
  end if;
  return v_verdict;
end
$$;

-- ── what the next one goes back to ───────────────────────────────────────────────

-- 0053's body and its answers, with another release to go back to: the last its host said is healthy, of those its disk
-- may still hold. Not one from before the last reinstall a provider took, which emptied it, and not one that is no newer
-- than what its host refused to go back to. A release issued while the one before was still being applied goes back past
-- that one and is refused for it, which says nothing against the newer: so what is let go of is the number it named.
create or replace function public.ops_release_reserve(p_server uuid, p_generation bigint)
returns table (verdict text, sequence bigint, healthy bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org         uuid;
  v_generation  bigint;
  v_stage       text;
  v_sequence    bigint;
  v_healthy     bigint;
begin
  -- The allocation row first, as every door of the journal: two signers wait for each other here, and the second reads
  -- the number the first was given.
  select a.org_id, a.generation, a.stage into v_org, v_generation, v_stage
    from public.ops_allocations a where a.server_id = p_server for no key update;
  if not found then
    return query select 'unadopted'::text, null::bigint, null::bigint;
    return;
  end if;
  if p_generation is distinct from v_generation then
    return query select 'stale'::text, null::bigint, null::bigint;
    return;
  end if;
  if not public.ops_takes_releases(v_stage) then
    return query select 'held'::text, null::bigint, null::bigint;
    return;
  end if;
  select coalesce(max(r.sequence), 0) + 1 into v_sequence
    from public.ops_releases r where r.server_id = p_server;
  select max(r.sequence) into v_healthy
    from public.ops_releases r
   where r.server_id = p_server and r.ended = 'healthy'
     and r.generation >= coalesce((select max(i.generation) from public.ops_intents i
           where i.server_id = p_server and i.kind = 'reinstall' and i.outcome = 'accepted'), 0)
     and r.sequence > coalesce((select max(n.way_back) from public.ops_releases n
           where n.server_id = p_server and n.refusal = 'no_way_back'), 0);
  insert into public.ops_releases (server_id, org_id, sequence, generation, way_back)
  values (p_server, v_org, v_sequence, v_generation, v_healthy);
  return query select 'reserved'::text, v_sequence, v_healthy;
end
$$;

revoke execute on function
  public.ops_release_put_off(uuid, bigint),
  public.ops_release_unheard(uuid, bigint, boolean),
  public.ops_release_keep_over_work(uuid, bigint, bigint, text, text, text),
  public.ops_release_reserve(uuid, bigint)
from public, anon, authenticated, service_role, uwu_ops;
grant execute on function
  public.ops_release_put_off(uuid, bigint),
  public.ops_release_unheard(uuid, bigint, boolean)
to service_role;
grant execute on function
  public.ops_release_keep_over_work(uuid, bigint, bigint, text, text, text),
  public.ops_release_reserve(uuid, bigint)
to uwu_ops;

commit;
