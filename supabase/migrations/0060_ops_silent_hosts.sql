-- ============================================================================
-- 0060: when a managed server's host last asked, and the two things only its silence tells (ADR-206, ADR-227).
--
-- A host that is in asks the product every few minutes what its server should run, and when it last did was kept
-- nowhere. So nobody heard of a host that had stopped asking, with its server down, cut off or left without its agent.
-- Nor of a release that was begun and never ended: its host says how one ended and nothing else of it, so one that
-- waits for a person looks like one that is still being applied. Now:
--   · `ops_agents.asked_at` keeps that moment, to about ten minutes. The two doors a host asks at,
--     `ops_agent_standing` (0047) and `ops_release_newest` (0053), have it written by `ops_agent_asked`. A host's place
--     that ended keeps it, so the latest of a server's rows is when that server was last seen;
--   · `ops_agents_silent` names each host that has asked nothing for so many hours, and `ops_releases_unended` each
--     release its host was given so many hours ago and has not ended, though it still asked after that. Both write down
--     what they name (`told_at`) as they name it, so a person hears of each once, and of a host again only when it came
--     back and stopped again. After how many hours, the product says (`app/src/lib/ops/missing-agents.ts`).
-- What neither says: an answer the network loses on its way to the product is not given again; a product that was away
-- itself for those hours heard no host, and names them all; a release whose host asked nothing after it was kept is its
-- host's silence; and a server its provider was told to end is not silent but going.
--
-- Expand only: three columns, three functions, and two bodies replaced whose answers are what they were, so the build
-- that is there works on with it. The two watches are asked by the deploy that follows, and it goes on before that one.
-- A host let in before it is counted from the moment it runs. The two doors write now, and the data API learns that when
-- it reads its schema again (`supabase/README.md`, step 5): until then a host is answered as ever and its asking is not
-- kept, so every host would be named silent once those hours are over. It may run again, and a lock that is not free
-- within five seconds ends it with nothing applied, as it does the undo. `supabase/checks/after-0060.sql` reads it back.
-- Undo:
--   begin;
--   set local lock_timeout = '5s';
--   drop function public.ops_agents_silent(integer), public.ops_releases_unended(integer);
--   create or replace function public.ops_agent_standing(p_key text)
--   returns table (server_id uuid, generation bigint)
--   language sql
--   stable
--   security definer
--   set search_path = ''
--   as $$
--     select g.server_id, a.generation
--       from public.ops_agents g
--       join public.ops_allocations a on a.server_id = g.server_id
--      where g.public_key = p_key and g.ended_at is null;
--   $$;
--   create or replace function public.ops_release_newest(p_key text)
--   returns table (generation bigint, manifest text, signature text, artifact text)
--   language sql
--   stable
--   security definer
--   set search_path = ''
--   as $$
--     select a.generation, r.manifest, r.signature, r.artifact
--       from public.ops_agents g
--       join public.ops_allocations a on a.server_id = g.server_id
--       left join lateral (
--         select k.manifest, k.signature, k.artifact, k.ended
--           from public.ops_releases k
--          where k.server_id = a.server_id and k.generation = a.generation and k.kept_at is not null
--            and public.ops_takes_releases(a.stage)
--          order by k.sequence desc
--          limit 1
--       ) r on r.ended is null
--      where g.public_key = p_key and g.ended_at is null;
--   $$;
--   drop function public.ops_agent_asked(text);
--   alter table public.ops_agents drop column asked_at, drop column told_at;
--   alter table public.ops_releases drop column told_at;
--   comment on table public.ops_agents is
--     'The hosts let in as a managed server''s agent, one admission a row: its token''s digest, then the host''s public key, '
--     'then its end. Written only through ops_agent_open, ops_agent_enroll, ops_agent_end and ops_agents_unclaimed.';
--   comment on table public.ops_releases is
--     'What each managed server is to run, one number a row: given, then the signed release kept under it, then how it ended. '
--     'Written only through ops_release_reserve, ops_release_keep and ops_release_keep_over_work by its issuer, and through '
--     'ops_release_report, ops_release_refuse, ops_release_put_off and ops_release_unheard by the product.';
--   commit;
-- ============================================================================

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regprocedure('public.ops_release_unheard(uuid, bigint, boolean)') is null then
    raise exception '0060 runs after 0054: the journal does not keep yet every word a release ends with'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── the moments ──────────────────────────────────────────────────────────────────

alter table public.ops_agents add column if not exists asked_at timestamptz;
alter table public.ops_agents add column if not exists told_at timestamptz;
alter table public.ops_releases add column if not exists told_at timestamptz;

comment on table public.ops_agents is
  'The hosts let in as a managed server''s agent, one admission a row: its token''s digest, then the host''s public key, '
  'then when it last asked, then its end. Written only through ops_agent_open, ops_agent_enroll, ops_agent_end, '
  'ops_agent_asked, ops_agents_unclaimed and ops_agents_silent.';
comment on column public.ops_agents.asked_at is
  'When this host last asked the product what its server should run, to about ten minutes: the last its server was seen. '
  'Null until it first asks.';
comment on column public.ops_agents.told_at is
  'When a person was last told that this host had stopped asking. Null until then.';
comment on table public.ops_releases is
  'What each managed server is to run, one number a row: given, then the signed release kept under it, then how it ended. '
  'Written only through ops_release_reserve, ops_release_keep and ops_release_keep_over_work by its issuer, and through '
  'ops_release_report, ops_release_refuse, ops_release_put_off, ops_release_unheard and ops_releases_unended by the '
  'product.';
comment on column public.ops_releases.told_at is
  'When a person was told that its host had been given it and never ended it. Null until then.';

-- Nobody kept when the hosts already in last asked, so they are counted from here.
update public.ops_agents set asked_at = clock_timestamp()
 where ended_at is null and enrolled_at is not null and asked_at is null;

-- ── a host asks ──────────────────────────────────────────────────────────────────

-- Keep that the host with this key asked now, once in ten minutes at most: it asks far oftener than a row is worth. The
-- host's answer never hangs on it. A row another transaction holds is left for its next asking, and so is a transaction
-- that only reads, which is how the data API runs a door it last read as `stable`.
create or replace function public.ops_agent_asked(p_key text) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('transaction_read_only')::boolean then
    return;
  end if;
  update public.ops_agents g set asked_at = clock_timestamp()
   where g.id = (select i.id from public.ops_agents i
                  where i.public_key = p_key and i.ended_at is null
                    and (i.asked_at is null or i.asked_at <= clock_timestamp() - interval '10 minutes')
                    for no key update skip locked);
end
$$;

-- 0047's body and its answer, for a host whose asking is kept.
create or replace function public.ops_agent_standing(p_key text)
returns table (server_id uuid, generation bigint)
language sql
volatile
security definer
set search_path = ''
as $$
  select public.ops_agent_asked(p_key);
  select g.server_id, a.generation
    from public.ops_agents g
    join public.ops_allocations a on a.server_id = g.server_id
   where g.public_key = p_key and g.ended_at is null;
$$;

-- 0053's body and its answer, for a host whose asking is kept.
create or replace function public.ops_release_newest(p_key text)
returns table (generation bigint, manifest text, signature text, artifact text)
language sql
volatile
security definer
set search_path = ''
as $$
  select public.ops_agent_asked(p_key);
  select a.generation, r.manifest, r.signature, r.artifact
    from public.ops_agents g
    join public.ops_allocations a on a.server_id = g.server_id
    left join lateral (
      select k.manifest, k.signature, k.artifact, k.ended
        from public.ops_releases k
       where k.server_id = a.server_id and k.generation = a.generation and k.kept_at is not null
         and public.ops_takes_releases(a.stage)
       order by k.sequence desc
       limit 1
    ) r on r.ended is null
   where g.public_key = p_key and g.ended_at is null;
$$;

-- ── what a person is told ────────────────────────────────────────────────────────

-- The hosts that are in and have asked nothing for so many hours, the hundred longest silent, each with since when: its
-- last asking, or its admission when it never asked. A token no host has brought has neither, and is not named here. Nor
-- is a host whose server its provider was told to end, since when that server goes is its provider's to say. One that
-- is asking at this very moment holds its row, and is left for the next asking to judge.
create or replace function public.ops_agents_silent(p_hours integer)
returns table (server_id uuid, org_id uuid, silent_since timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_hours is null or p_hours < 1 then
    raise exception 'a host is silent after an hour at the least, not %', coalesce(p_hours::text, 'null')
      using errcode = 'invalid_parameter_value';
  end if;
  return query
  with due as (
    select g.id
      from public.ops_agents g
     where g.ended_at is null
       and coalesce(g.asked_at, g.enrolled_at) <= clock_timestamp() - make_interval(hours => p_hours)
       and (g.told_at is null or g.told_at < g.asked_at)
       and not exists (select 1 from public.ops_intents i
                        where i.server_id = g.server_id and i.kind = 'cancel' and i.outcome = 'accepted')
     order by coalesce(g.asked_at, g.enrolled_at), g.id
     limit 100
       for no key update of g skip locked
  ), told as (
    update public.ops_agents g set told_at = clock_timestamp()
      from due
     where g.id = due.id
    returning g.id, g.server_id, g.org_id, coalesce(g.asked_at, g.enrolled_at) as since
  )
  select t.server_id, t.org_id, t.since from told t order by t.since, t.id;
end
$$;

-- The releases kept so many hours ago that have not ended, the hundred oldest, each with its number and since when. Of
-- each server the newest of its present generation alone, the one its host is offered or at work on, and only when that
-- host has asked since it was kept.
create or replace function public.ops_releases_unended(p_hours integer)
returns table (server_id uuid, org_id uuid, sequence bigint, kept_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_hours is null or p_hours < 1 then
    raise exception 'a release is late after an hour at the least, not %', coalesce(p_hours::text, 'null')
      using errcode = 'invalid_parameter_value';
  end if;
  return query
  with due as (
    -- The allocation row first, as every door here; a server another door is at is left for the next asking.
    select a.server_id, r.sequence
      from public.ops_allocations a
      join public.ops_agents g on g.server_id = a.server_id and g.ended_at is null
     cross join lateral (
      select k.sequence, k.kept_at, k.ended, k.told_at
        from public.ops_releases k
       where k.server_id = a.server_id and k.generation = a.generation and k.kept_at is not null
       order by k.sequence desc
       limit 1
     ) r
     where public.ops_takes_releases(a.stage) and r.ended is null and r.told_at is null
       and r.kept_at <= clock_timestamp() - make_interval(hours => p_hours) and g.asked_at > r.kept_at
     order by r.kept_at, a.server_id
     limit 100
       for no key update of a skip locked
  ), told as (
    update public.ops_releases r set told_at = clock_timestamp()
      from due
     where r.server_id = due.server_id and r.sequence = due.sequence and r.ended is null and r.told_at is null
    returning r.server_id, r.org_id, r.sequence, r.kept_at
  )
  select t.server_id, t.org_id, t.sequence, t.kept_at from told t order by t.kept_at, t.server_id;
end
$$;

revoke execute on function
  public.ops_agent_asked(text),
  public.ops_agent_standing(text),
  public.ops_release_newest(text),
  public.ops_agents_silent(integer),
  public.ops_releases_unended(integer)
from public, anon, authenticated, service_role, uwu_ops;
grant execute on function
  public.ops_agent_standing(text),
  public.ops_release_newest(text),
  public.ops_agents_silent(integer),
  public.ops_releases_unended(integer)
to service_role;

commit;
