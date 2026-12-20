-- ============================================================================
-- 0033: the journal Rust Ops reserves a provider command in before it sends it (ADR-180, V6 slice 1).
--
-- Ordering or cancelling a server costs money or cannot be taken back, so each command is an intent reserved here
-- first, by one controller, and its outcome is written back by the controller that holds it. The database is the last
-- guard, whatever the planner gets wrong:
--   · one intent per (server, generation, command, attempt), and one command in flight per server, of any kind or
--     generation, until its outcome is known (an unknown answer is settled by a lookup or a person, never resent);
--   · a server is ordered once and ended once: no attempt after an accepted one, under any later generation either,
--     since an order a new authority cannot see yet at the provider is still an order;
--   · the server's generation only grows, and a reservation under an older one is refused (the fencing token);
--   · an outcome is written only with the claim version the holder was given and before its lease ends by the
--     database's clock; a holder that lost its lease writes nothing, and the next one reclaims the intent as unknown;
--   · every write to a server's journal locks its allocation row first, so two controllers on one server take turns
--     and a settle, a reservation and an advance never interleave.
-- A server with a journal cannot be deleted, and the server's own role holds no DELETE here: an order never drops
-- out of the books. The organization behind it cannot be deleted either until its servers are settled by hand.
--
-- The outcome is written by the functions below; the server's role reads the tables directly.
--
-- Expand only: nothing reads or writes these until Rust Ops runs, and it runs nowhere yet.
-- Undo:
--   drop function public.ops_reclaim(bigint, text, integer), public.ops_settle(bigint, bigint, text, text),
--     public.ops_reserve(uuid, bigint, text, integer, text, integer), public.ops_advance(uuid, bigint),
--     public.ops_adopt(uuid);
--   drop table public.ops_intents; drop table public.ops_allocations; drop function public.ops_generation_only_grows();
-- ============================================================================

begin;

-- ── one row per server Rust Ops manages: its generation ────────────────────────

create table if not exists public.ops_allocations (
  server_id   uuid primary key references public.managed_servers (id) on delete restrict,
  org_id      uuid not null references public.organizations (id) on delete restrict,
  generation  bigint not null default 1 check (generation >= 1),
  moved_at    timestamptz not null default now(),
  constraint ops_allocations_tenant unique (server_id, org_id)
);

create index if not exists idx_ops_allocations_org on public.ops_allocations (org_id);

comment on table public.ops_allocations is
  'A server Rust Ops manages and the generation of its management authority, which only grows (the fencing token).';

create or replace function public.ops_generation_only_grows() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.generation < old.generation then
    raise exception 'the generation of server % may not go back from % to %', old.server_id, old.generation, new.generation
      using errcode = 'check_violation';
  end if;
  new.moved_at := now();
  return new;
end
$$;

drop trigger if exists trg_ops_generation_only_grows on public.ops_allocations;
create trigger trg_ops_generation_only_grows
  before update on public.ops_allocations
  for each row execute function public.ops_generation_only_grows();

-- ── the intents ─────────────────────────────────────────────────────────────────

create table if not exists public.ops_intents (
  id             bigint generated always as identity primary key,
  org_id         uuid not null,
  server_id      uuid not null,
  generation     bigint not null check (generation >= 1),
  kind           text not null check (kind in ('create', 'cancel')),
  -- more than any retry policy needs; a planner that loops stops here
  attempt        smallint not null check (attempt between 1 and 20),
  outcome        text not null default 'reserved' check (outcome in ('reserved', 'unknown', 'accepted', 'refused')),
  provider_ref   text check (provider_ref is null or char_length(provider_ref) between 1 and 200),
  holder         text not null check (char_length(holder) between 1 and 120),
  claim_version  bigint not null default 1 check (claim_version >= 1),
  leased_until   timestamptz not null,
  reserved_at    timestamptz not null default now(),
  settled_at     timestamptz,
  constraint ops_intents_allocation foreign key (server_id, org_id)
    references public.ops_allocations (server_id, org_id) on delete restrict,
  constraint ops_intents_once unique (server_id, generation, kind, attempt),
  constraint ops_intents_settled check ((outcome in ('accepted', 'refused')) = (settled_at is not null)),
  -- an order the provider took carries the provider's own id, so the server can be found again
  constraint ops_intents_order_found check (kind <> 'create' or outcome <> 'accepted' or provider_ref is not null)
);

create unique index if not exists ops_intents_one_in_flight on public.ops_intents (server_id)
  where outcome in ('reserved', 'unknown');

create unique index if not exists ops_intents_accepted_once on public.ops_intents (server_id, kind)
  where outcome = 'accepted';

comment on table public.ops_intents is
  'A provider command Rust Ops reserved before sending it: one per server, generation, command and attempt, its outcome written by the holder of its claim.';

-- ── the server's only ───────────────────────────────────────────────────────────

alter table public.ops_allocations enable row level security;
alter table public.ops_intents enable row level security;

revoke all on public.ops_allocations, public.ops_intents from anon, authenticated;
revoke delete, truncate on public.ops_allocations, public.ops_intents from service_role;
grant select, insert, update on public.ops_allocations, public.ops_intents to service_role;

-- ── the doors: each locks the server's allocation row before it writes ─────────

-- A server enters the journal at generation 1, under its own organization. The generation it holds is returned;
-- null when no such server exists.
create or replace function public.ops_adopt(p_server uuid) returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_generation bigint;
begin
  insert into public.ops_allocations (server_id, org_id)
  select s.id, s.org_id from public.managed_servers s where s.id = p_server
  on conflict (server_id) do nothing;
  select a.generation into v_generation from public.ops_allocations a where a.server_id = p_server;
  return v_generation;
end
$$;

-- The next generation, only from the one the caller saw (compare-and-set); null when it moved since.
create or replace function public.ops_advance(p_server uuid, p_seen bigint) returns bigint
language sql
set search_path = ''
as $$
  update public.ops_allocations a set generation = a.generation + 1
   where a.server_id = p_server and a.generation = p_seen
  returning a.generation;
$$;

-- Reserve one attempt of a command. Exactly one row: `reserved` with the intent and its claim version, or why not:
-- `taken` (another controller holds this attempt), `busy` (another command is in flight on the server), `done` (the
-- command was accepted before, under any generation), `stale` (the generation moved), `unadopted` (the server is not
-- in the journal).
-- A lease is 1 second to 15 minutes: longer than the provider call's own time limit, short enough that a lost
-- controller's intent is reclaimed within a quarter hour.
create or replace function public.ops_reserve(
  p_server uuid, p_generation bigint, p_kind text, p_attempt integer, p_holder text, p_lease_seconds integer
) returns table (verdict text, intent_id bigint, claim_version bigint)
language plpgsql
set search_path = ''
as $$
declare
  v_org uuid;
  v_current bigint;
  v_id bigint;
  v_claim bigint;
begin
  if p_lease_seconds is null or p_lease_seconds not between 1 and 900 then
    raise exception 'a lease is 1 to 900 seconds, not %', p_lease_seconds using errcode = 'invalid_parameter_value';
  end if;
  select a.org_id, a.generation into v_org, v_current
    from public.ops_allocations a where a.server_id = p_server for no key update;
  if not found then
    return query select 'unadopted'::text, null::bigint, null::bigint;
    return;
  end if;
  if v_current <> p_generation then
    return query select 'stale'::text, null::bigint, null::bigint;
    return;
  end if;
  if exists (
    select 1 from public.ops_intents i
     where i.server_id = p_server and i.kind = p_kind and i.outcome = 'accepted'
  ) then
    return query select 'done'::text, null::bigint, null::bigint;
    return;
  end if;
  insert into public.ops_intents as i (org_id, server_id, generation, kind, attempt, holder, leased_until)
  values (v_org, p_server, p_generation, p_kind, p_attempt, p_holder, now() + make_interval(secs => p_lease_seconds))
  on conflict do nothing
  returning i.id, i.claim_version into v_id, v_claim;
  if v_id is not null then
    return query select 'reserved'::text, v_id, v_claim;
  elsif exists (
    select 1 from public.ops_intents i
     where i.server_id = p_server and i.generation = p_generation and i.kind = p_kind and i.attempt = p_attempt
  ) then
    return query select 'taken'::text, null::bigint, null::bigint;
  else
    return query select 'busy'::text, null::bigint, null::bigint;
  end if;
end
$$;

-- Write how an attempt ended: `accepted`, `refused`, or `unknown` when the answer was lost. Only with the holder's
-- claim version, before its lease ends, once from `reserved`, and from `unknown` only to what a lookup found.
-- False when nothing was written: the caller lost its claim and stops.
create or replace function public.ops_settle(p_intent bigint, p_claim bigint, p_outcome text, p_provider_ref text)
returns boolean
language plpgsql
set search_path = ''
as $$
declare
  v_server uuid;
  v_rows integer;
begin
  if p_outcome is null or p_outcome not in ('accepted', 'refused', 'unknown') then
    raise exception 'an outcome is accepted, refused or unknown, not %', p_outcome using errcode = 'invalid_parameter_value';
  end if;
  select i.server_id into v_server from public.ops_intents i where i.id = p_intent;
  if not found then
    return false;
  end if;
  perform 1 from public.ops_allocations a where a.server_id = v_server for no key update;
  update public.ops_intents i
     set outcome = p_outcome,
         provider_ref = coalesce(p_provider_ref, i.provider_ref),
         settled_at = case when p_outcome in ('accepted', 'refused') then now() end
   where i.id = p_intent
     and i.claim_version = p_claim
     and i.leased_until > now()
     and (i.outcome = 'reserved' or (i.outcome = 'unknown' and p_outcome <> 'unknown'));
  get diagnostics v_rows = row_count;
  return v_rows = 1;
end
$$;

-- Take over an intent whose lease ended: the claim version grows, so the old holder can write nothing, and an intent
-- still `reserved` becomes `unknown`, since its command may have reached the provider. The new claim version, or
-- null while the lease still runs or the outcome is known.
create or replace function public.ops_reclaim(p_intent bigint, p_holder text, p_lease_seconds integer)
returns bigint
language plpgsql
set search_path = ''
as $$
declare
  v_server uuid;
  v_claim bigint;
begin
  if p_lease_seconds is null or p_lease_seconds not between 1 and 900 then
    raise exception 'a lease is 1 to 900 seconds, not %', p_lease_seconds using errcode = 'invalid_parameter_value';
  end if;
  select i.server_id into v_server from public.ops_intents i where i.id = p_intent;
  if not found then
    return null;
  end if;
  perform 1 from public.ops_allocations a where a.server_id = v_server for no key update;
  update public.ops_intents i
     set claim_version = i.claim_version + 1,
         holder = p_holder,
         outcome = 'unknown',
         leased_until = now() + make_interval(secs => p_lease_seconds)
   where i.id = p_intent and i.outcome in ('reserved', 'unknown') and i.leased_until <= now()
  returning i.claim_version into v_claim;
  return v_claim;
end
$$;

revoke execute on function
  public.ops_adopt(uuid),
  public.ops_advance(uuid, bigint),
  public.ops_reserve(uuid, bigint, text, integer, text, integer),
  public.ops_settle(bigint, bigint, text, text),
  public.ops_reclaim(bigint, text, integer),
  public.ops_generation_only_grows()
from public, anon, authenticated;

grant execute on function
  public.ops_adopt(uuid),
  public.ops_advance(uuid, bigint),
  public.ops_reserve(uuid, bigint, text, integer, text, integer),
  public.ops_settle(bigint, bigint, text, text),
  public.ops_reclaim(bigint, text, integer)
to service_role;

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY (Supabase → SQL Editor):
--
--    select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type)
--      from information_schema.role_table_grants
--     where table_schema = 'public' and table_name in ('ops_allocations', 'ops_intents') group by 1, 2;
--    -- expect: service_role with INSERT, SELECT, UPDATE on each, and nothing for anon or authenticated
--
--    select p.proname, has_function_privilege('anon', p.oid, 'execute') as anon,
--           has_function_privilege('authenticated', p.oid, 'execute') as signed_in,
--           has_function_privilege('service_role', p.oid, 'execute') as server
--      from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'ops\_%';
--    -- expect: anon and signed_in false everywhere; server true but for ops_generation_only_grows
-- ════════════════════════════════════════════════════════════════════════════
