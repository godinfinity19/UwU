-- ============================================================================
-- 0053: what a managed server is to run, and what its host says of it (W-221, V6 plan §4 `applyRelease` and §8).
--
-- A release is signed by Rust Ops for one server under one generation, and applied by that server's agent. The agent
-- tells an old release from a new one by its number alone, so a number is given once and never twice. One row here is
-- one number, from the moment it is given to the host's word on how the release under it ended:
--   · `ops_release_reserve` gives a server's next number under its allocation's lock, before anything is signed. A
--     signer that stops after it leaves a number nobody uses, and signs under another: a number whose release may have
--     gone out is never given again;
--   · `ops_release_keep` keeps what was signed under its number: the manifest's very bytes, the signature over them and
--     the artifact they name. Once, and only while the generation it was signed for is the server's. The row itself
--     holds that the manifest names this server, this generation and this number, and that artifact by its digest;
--   · `ops_release_newest` is what a host is offered: the newest release kept under its server's present generation,
--     until that host says how it ended. An older one is never offered in its place;
--   · `ops_release_report` keeps how it ended, in the word of the host that is in now: `healthy`, `rolled_back` or
--     `stuck`. The first word stands;
--   · `ops_move` answers `unapplied`, and moves nothing, for `verifying` to `ready_paused` before the host said that the
--     newest release it was given is healthy. The row's trigger holds a hand to the same.
-- The database checks no signature, and holds no key to make one: the agent does, with a key its server's first boot
-- brought it. Whoever can write here can keep a host from a release, and cannot make it run one.
--
-- Expand only: a table, five functions, and two bodies replaced. Nothing calls the new ones while `OPS_AGENT_DOOR` is
-- unset and Rust Ops has no release key, and with no release kept the two bodies answer as 0050's.
-- Undo: `ops_authority_held` and `ops_authority_moves_forward` back to 0050's bodies, then
--   drop function public.ops_release_report(text, bigint, text), public.ops_release_newest(text),
--     public.ops_release_keep(uuid, bigint, bigint, text, text, text), public.ops_release_reserve(uuid, bigint),
--     public.ops_takes_releases(text);
--   drop table public.ops_releases;
-- ============================================================================

begin;

-- 0050 writes the two bodies this file replaces, and would put its own back if it ran after it.
do $$
begin
  if to_regprocedure('public.ops_ask(uuid, bigint, text)') is null then
    raise exception '0053 runs after 0051: the journal has not said yet which host a server waits for'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── one number a row ─────────────────────────────────────────────────────────────

create table if not exists public.ops_releases (
  server_id    uuid not null,
  org_id       uuid not null,
  sequence     bigint not null check (sequence >= 1),
  generation   bigint not null check (generation >= 1),
  reserved_at  timestamptz not null default clock_timestamp(),
  manifest     text check (octet_length(manifest) <= 4096),
  signature    text check (signature ~ '^[0-9a-f]{128}$'),
  artifact     text check (octet_length(artifact) <= 4096),
  kept_at      timestamptz,
  ended        text check (ended in ('healthy', 'rolled_back', 'stuck')),
  reported_at  timestamptz,
  constraint ops_releases_number_once primary key (server_id, sequence),
  constraint ops_releases_kept_whole check (num_nulls(manifest, signature, artifact, kept_at) in (0, 4)),
  -- the lines a manifest always begins with (`runtime/agent/src/release.rs`)
  constraint ops_releases_says_its_row check (manifest is null or (
    split_part(manifest, E'\n', 1) = 'uwu-release 1'
    and split_part(manifest, E'\n', 3) = 'target ' || server_id::text
    and split_part(manifest, E'\n', 4) = 'generation ' || generation::text
    and split_part(manifest, E'\n', 5) = 'sequence ' || sequence::text
    and split_part(manifest, E'\n', 7) = 'digest ' || encode(sha256(convert_to(artifact, 'UTF8')), 'hex'))),
  constraint ops_releases_reported check (
    (ended is null) = (reported_at is null) and (ended is null or kept_at is not null)),
  constraint ops_releases_allocation foreign key (server_id, org_id)
    references public.ops_allocations (server_id, org_id) on delete restrict
);

comment on table public.ops_releases is
  'What each managed server is to run, one number a row: given, then the signed release kept under it, then how it ended '
  'on its host. Written only through ops_release_reserve, ops_release_keep and ops_release_report.';
comment on column public.ops_releases.sequence is
  'Its place among all the releases of its server, whatever their generation. Never given twice, whether or not '
  'anything was signed under it.';
comment on column public.ops_releases.ended is
  'How it ended, as the host that was in then said it. Null until that host says.';

alter table public.ops_releases enable row level security;

revoke all on public.ops_releases from anon, authenticated, service_role, uwu_ops;
grant select on public.ops_releases to service_role;

-- ── while the company runs the server ────────────────────────────────────────────

-- The stages a release may be issued and offered in: the server is the company's, and its host is one it prepared.
create or replace function public.ops_takes_releases(p_stage text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_stage in ('managed', 'rebuilding', 'verifying', 'ready_paused'), false);
$$;

-- ── Rust Ops issues it ───────────────────────────────────────────────────────────

-- A server's next number, under the generation the caller saw: `reserved` with it, and with the number its host goes
-- back to if this one does not take, the last it said is healthy under this generation, when there is one. Or no number
-- and why: `stale` (the generation moved), `held` (the server is its customer's, or on its way there or back) or
-- `unadopted`.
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
  select coalesce(max(r.sequence), 0) + 1,
         max(r.sequence) filter (where r.generation = v_generation and r.ended = 'healthy')
    into v_sequence, v_healthy
    from public.ops_releases r where r.server_id = p_server;
  insert into public.ops_releases (server_id, org_id, sequence, generation)
  values (p_server, v_org, v_sequence, v_generation);
  return query select 'reserved'::text, v_sequence, v_healthy;
end
$$;

-- Keep what was signed under a number: `kept` (now, or already and the same); `taken` (something else was kept there);
-- `unreserved` (the number was never given under this generation); `stale`, `held` or `unadopted`, as above.
create or replace function public.ops_release_keep(
  p_server uuid, p_generation bigint, p_sequence bigint, p_manifest text, p_signature text, p_artifact text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_generation  bigint;
  v_stage       text;
  v_row         public.ops_releases%rowtype;
begin
  if p_manifest is null or p_signature is null or p_artifact is null then
    raise exception 'a release is a manifest, a signature and an artifact' using errcode = 'invalid_parameter_value';
  end if;
  select a.generation, a.stage into v_generation, v_stage
    from public.ops_allocations a where a.server_id = p_server for no key update;
  if not found then
    return 'unadopted';
  end if;
  if p_generation is distinct from v_generation then
    return 'stale';
  end if;
  if not public.ops_takes_releases(v_stage) then
    return 'held';
  end if;
  select * into v_row from public.ops_releases r
   where r.server_id = p_server and r.sequence = p_sequence and r.generation = p_generation;
  if not found then
    return 'unreserved';
  end if;
  if v_row.kept_at is not null then
    return case when (v_row.manifest, v_row.signature, v_row.artifact) = (p_manifest, p_signature, p_artifact)
                then 'kept' else 'taken' end;
  end if;
  update public.ops_releases r
     set manifest = p_manifest, signature = p_signature, artifact = p_artifact, kept_at = clock_timestamp()
   where r.server_id = p_server and r.sequence = p_sequence;
  return 'kept';
end
$$;

-- ── the host takes it ────────────────────────────────────────────────────────────

-- The server's generation for a host that is in, and the newest release kept under it while no host said how it ended.
-- The last three are null when there is none to apply; no row at all for a key that was never let in or has ended.
create or replace function public.ops_release_newest(p_key text)
returns table (generation bigint, manifest text, signature text, artifact text)
language sql
stable
security definer
set search_path = ''
as $$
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

-- How a release ended, said by the host that is in: `written` (now, or already and the same); `settled` (another word
-- stands); `unknown` (no release kept under the server's present generation has that number). The generation comes with
-- each. `refused`, with none, for a host that is not in or no longer is.
create or replace function public.ops_release_report(p_key text, p_sequence bigint, p_ended text)
returns table (verdict text, generation bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_server      uuid;
  v_generation  bigint;
  v_ended       text;
begin
  if p_ended is null or p_ended not in ('healthy', 'rolled_back', 'stuck') then
    raise exception 'a release ends healthy, rolled_back or stuck, not %', coalesce(p_ended, 'null')
      using errcode = 'invalid_parameter_value';
  end if;
  select g.server_id into v_server from public.ops_agents g where g.public_key = p_key;
  -- The allocation row first, as every door of the journal: a host being turned away is waited for, then read again.
  select a.generation into v_generation
    from public.ops_allocations a where a.server_id = v_server for no key update;
  if not exists (select 1 from public.ops_agents g where g.public_key = p_key and g.ended_at is null) then
    return query select 'refused'::text, null::bigint;
    return;
  end if;
  select r.ended into v_ended
    from public.ops_releases r
   where r.server_id = v_server and r.sequence = p_sequence and r.generation = v_generation and r.kept_at is not null;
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

-- ── a restored server waits for it ───────────────────────────────────────────────

-- 0050's answer, with the release: `unapplied` when the server would be called restored before its host said that the
-- newest release kept under its present generation is healthy. The newest alone: an older one is offered to nobody any
-- more, so one that was replaced or did not take could never be said to be healthy. With none kept, the server stands
-- on its host as before.
create or replace function public.ops_authority_held(p_server uuid, p_to text) returns text
language sql
stable
set search_path = ''
as $$
  select case
           when p_to in ('sealed', 'customer_setup') and held.any_open then 'unsettled'
           when p_to = 'self_managed' and held.reinstall_open then 'unsettled'
           when p_to = 'self_managed' and held.reinstalled then 'sent'
           when p_to = 'rebuilding' and not held.reinstalled then 'unsent'
           when p_to = 'verifying' and public.ops_host_seen(p_server) <> 'heard'
             and exists (select 1 from public.ops_allocations a where a.server_id = p_server and a.stage = 'rebuilding')
             then 'unseen'
           when p_to = 'ready_paused' and public.ops_host_seen(p_server) <> 'let_in' then 'unseen'
           when p_to = 'ready_paused' and exists (
             select 1 from (
               select r.ended from public.ops_releases r
                 join public.ops_allocations a on a.server_id = r.server_id and a.generation = r.generation
                where r.server_id = p_server and r.kept_at is not null
                order by r.sequence desc limit 1
             ) newest where newest.ended is distinct from 'healthy') then 'unapplied'
         end
    from (
      select coalesce(bool_or(i.open), false) as any_open,
             coalesce(bool_or(i.open and i.its_reinstall), false) as reinstall_open,
             coalesce(bool_or(i.outcome = 'accepted' and i.its_reinstall), false) as reinstalled
        from (
          select c.outcome, c.outcome in ('reserved', 'unknown') as open,
                 c.kind = 'reinstall' and c.generation = a.generation as its_reinstall
            from public.ops_allocations a join public.ops_intents c on c.server_id = a.server_id
           where a.server_id = p_server
        ) i
    ) held;
$$;

-- 0050's trigger body, with a word for the release not applied.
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
    raise exception 'server %: % %', old.server_id, new.stage, case v_held
        when 'unsent' then 'before its provider took a reinstall under this generation'
        when 'sent' then 'after its provider took the reinstall that wipes it'
        when 'unseen' then 'before the host its reinstall installed was seen'
        when 'unapplied' then 'before its host said that its newest release is healthy'
        else 'while a command reserved for it may still reach its provider'
      end
      using errcode = 'check_violation';
  end if;
  raise exception 'server %: the diagram draws no move from % (revision %, generation %) to % (revision %, generation %)',
    old.server_id, old.stage, old.revision, old.generation, new.stage, new.revision, new.generation
    using errcode = 'check_violation';
end
$$;

revoke execute on function
  public.ops_takes_releases(text),
  public.ops_release_reserve(uuid, bigint),
  public.ops_release_keep(uuid, bigint, bigint, text, text, text),
  public.ops_release_newest(text),
  public.ops_release_report(text, bigint, text),
  public.ops_authority_held(uuid, text),
  public.ops_authority_moves_forward()
from public, anon, authenticated, service_role, uwu_ops;
grant execute on function
  public.ops_release_reserve(uuid, bigint),
  public.ops_release_keep(uuid, bigint, bigint, text, text, text)
to uwu_ops;
grant execute on function
  public.ops_release_newest(text),
  public.ops_release_report(text, bigint, text)
to service_role;

commit;
