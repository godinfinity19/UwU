-- ============================================================================
-- 0061: an order leaves only for what the product asked, under a ceiling, on the word of who sent it (ADR-249).
--
-- A server costs money each month, so each command to a hosting provider now stands on four things, and all four are
-- read in the one statement that lets it go (`ops_dispatch_once`), under the server's allocation row:
--
--   · the wish: `ops_desires` says what the product wants of the server under its current generation, and a wish to
--     have a server carries its terms: provider, product, region, the most it may cost a month, and the payment it
--     stands on. No terms, no order. The receipt keeps the terms it was given, and the order is made from the receipt;
--   · the ceiling: `ops_limits`, one row its owner writes. Orders are counted over every server under one lock. No row
--     is no order: a number nobody set is not a number without end;
--   · the stage: an end goes out while the company manages the server, or when the wish says the contract ends though
--     its customer holds it, and a wipe goes out within a day of its approval;
--   · the sender: `uwu_provider`, the role of the one program that holds the provider's key. It adds the receipt, and
--     writes on it what the provider answered (`ops_dispatch_answer`).
--
-- `ops_settle` then writes in the journal what the receipt says and nothing else: accepted is an order the provider
-- took, under its own reference, and refused is one that it turned down. A command turned down before it left, for a full
-- limit or a stage it did not suit, used no attempt: its sender hands the receipt back (`ops_dispatch_back`), Rust Ops
-- gives the attempt back (`turned_down`), and it is asked again while it is wanted. One server at a provider is one
-- allocation's. An answer that was lost is settled by what the provider shows, or by a person who looked
-- (`ops_dispatch_found`), whose word and reason are kept.
--
-- A wish to end a server is about its contract, not about who manages it: it moves on with the server's generation.
--
-- What is wanted and not done is told to a person: Rust Ops writes on the wish what it waits for one with
-- (`ops_desire_waits`), and the product's minute hears of each such wish, and of each the hours have passed over, once
-- (`ops_desires_undone`).
--
-- Run after 0060, with the release that takes the hosting door out of the site: the site's own role loses the doors of
-- an order here. Expand only: no row of `ops_limits` is written, so nothing can be ordered until its owner writes one.
-- Undo:
--   begin;
--   set local lock_timeout = '5s';
--   drop trigger ops_desires_end_follows on public.ops_allocations;
--   drop trigger trg_ops_server_undrawn on public.ops_intents;
--   create or replace function public.ops_server_drawn() returns trigger
--   language plpgsql
--   security definer
--   set search_path = ''
--   set lock_timeout = '2s'
--   as $$
--   begin
--     begin
--       perform public.ops_server_draw(new.server_id);
--     exception when others then
--       raise warning 'server %: its row was not drawn from the journal: % (%)', new.server_id, sqlerrm, sqlstate;
--     end;
--     return null;
--   end
--   $$;
--   drop function public.ops_desires_undone(integer), public.ops_desire_waits(uuid, bigint, text),
--     public.ops_desires_end_follows(), public.ops_dispatch_found(bigint, text, text, date, uuid, text),
--     public.ops_server_address(uuid, inet), public.ops_dispatches_of(uuid),
--     public.ops_dispatch_back(bigint), public.ops_dispatch_answer(bigint, text, text, date),
--     public.ops_dispatch_once(uuid, bigint, text, integer),
--     public.ops_within_limits(text, uuid, integer),
--     public.ops_desire(uuid, uuid, bigint, text, text, text, text, integer, text, boolean);
--   drop table public.ops_limits;
--   drop index public.ops_dispatches_one_owner, public.idx_ops_dispatches_kind;
--   alter table public.ops_dispatches
--     drop column kind, drop column provider, drop column product, drop column region, drop column monthly_cents,
--     drop column payment, drop column answer, drop column provider_ref, drop column ends_on, drop column answered_at,
--     drop column found_by, drop column found_why;
--   alter table public.ops_desires
--     drop column provider, drop column product, drop column region, drop column monthly_cents, drop column payment,
--     drop column though_handed, drop column waits_for, drop column waits_since, drop column told_at;
--   create or replace function public.ops_desire(p_server uuid, p_org uuid, p_seen bigint, p_desired text)
--   returns text
--   language plpgsql
--   security definer
--   set search_path = ''
--   as $$
--   declare
--     v_current bigint;
--   begin
--     if p_desired is null or p_desired not in ('running', 'ended') then
--       raise exception 'a desired state is running or ended, not %', p_desired using errcode = 'invalid_parameter_value';
--     end if;
--     -- The allocation row first, as every door of the journal: a desired state waits for an advance in flight and is
--     -- then judged against the generation it left.
--     select a.generation into v_current
--       from public.ops_allocations a
--      where a.server_id = p_server and a.org_id = p_org
--        for no key update;
--     if not found then
--       return 'unadopted';
--     end if;
--     if p_seen is distinct from v_current then
--       return 'stale';
--     end if;
--     insert into public.ops_desires (server_id, org_id, generation, desired)
--     values (p_server, p_org, v_current, p_desired)
--     on conflict (server_id) do update
--       set generation = excluded.generation, desired = excluded.desired, written_at = now();
--     return 'written';
--   end
--   $$;
--   revoke execute on function public.ops_desire(uuid, uuid, bigint, text) from public, anon, authenticated, service_role, uwu_ops;
--   create or replace function public.ops_dispatch_once(p_server uuid, p_generation bigint, p_kind text, p_attempt integer)
--   returns table (verdict text, intent_id bigint, org_id uuid)
--   language plpgsql
--   security definer
--   set search_path = ''
--   as $$
--   declare
--     v_id bigint;
--     v_org uuid;
--     v_outcome text;
--     v_live boolean;
--     v_current bigint;
--     v_stage text;
--   begin
--     if p_kind is null or p_kind not in ('create', 'cancel', 'reinstall') then
--       raise exception 'a command is create, cancel or reinstall, not %', p_kind using errcode = 'invalid_parameter_value';
--     end if;
--     -- The allocation row first, as every door of the journal: a receipt waits for an advance in flight and then reads
--     -- the generation it left, so no order is dispatched under a generation that is being moved on from.
--     select a.generation, a.stage into v_current, v_stage
--       from public.ops_allocations a where a.server_id = p_server for no key update;
--     select i.id, i.org_id, i.outcome, i.leased_until > now()
--       into v_id, v_org, v_outcome, v_live
--       from public.ops_intents i
--      where i.server_id = p_server and i.generation = p_generation and i.kind = p_kind and i.attempt = p_attempt;
--     if not found then
--       return query select 'unreserved'::text, null::bigint, null::uuid;
--       return;
--     end if;
--     if exists (select 1 from public.ops_dispatches d where d.intent_id = v_id) then
--       return query select 'repeat'::text, v_id, v_org;
--       return;
--     end if;
--     -- The stage is read again for the one command that wipes a server: every move out of it is held while a reinstall is
--     -- open, so it can only have been moved by a hand that turned that guard off, and nothing is wiped on its word.
--     if v_current <> p_generation or (p_kind = 'reinstall' and v_stage <> 'restore_approved') then
--       return query select 'stale'::text, v_id, v_org;
--       return;
--     end if;
--     if v_outcome <> 'reserved' or not v_live then
--       return query select 'unreserved'::text, v_id, v_org;
--       return;
--     end if;
--     insert into public.ops_dispatches (intent_id, org_id) values (v_id, v_org);
--     return query select 'dispatch'::text, v_id, v_org;
--   end
--   $$;
--   revoke execute on function public.ops_dispatch_once(uuid, bigint, text, integer) from public, anon, authenticated, uwu_ops;
--   grant execute on function public.ops_dispatch_once(uuid, bigint, text, integer) to service_role;
--   create or replace function public.ops_settle(p_intent bigint, p_claim bigint, p_outcome text, p_provider_ref text)
--   returns boolean
--   language plpgsql
--   security definer
--   set search_path = ''
--   as $$
--   declare
--     v_server uuid;
--     v_rows integer;
--   begin
--     if p_outcome is null or p_outcome not in ('accepted', 'refused', 'unknown') then
--       raise exception 'an outcome is accepted, refused or unknown, not %', p_outcome using errcode = 'invalid_parameter_value';
--     end if;
--     select i.server_id into v_server from public.ops_intents i where i.id = p_intent;
--     if not found then
--       return false;
--     end if;
--     perform 1 from public.ops_allocations a where a.server_id = v_server for no key update;
--     update public.ops_intents i
--        set outcome = p_outcome,
--            provider_ref = coalesce(p_provider_ref, i.provider_ref),
--            settled_at = case when p_outcome in ('accepted', 'refused') then now() end
--      where i.id = p_intent
--        and i.claim_version = p_claim
--        and i.leased_until > now()
--        and (i.outcome = 'reserved' or (i.outcome = 'unknown' and p_outcome <> 'unknown'));
--     get diagnostics v_rows = row_count;
--     return v_rows = 1;
--   end
--   $$;
--   revoke execute on function public.ops_agent_open(uuid, bigint, integer), public.ops_host_seen(uuid) from uwu_provider;
--   grant execute on function public.ops_agent_open(uuid, bigint, integer) to service_role;
--   drop role uwu_provider;
--   commit;
-- ============================================================================

begin;

set local lock_timeout = '5s';

-- 0048 writes a body this file replaces, and would put its own back if it ran after it.
do $$
begin
  if to_regprocedure('public.ops_agents_silent(integer)') is null then
    raise exception '0061 runs after 0060' using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── who sends ────────────────────────────────────────────────

do $$
begin
  if not exists (select 1 from pg_catalog.pg_roles where rolname = 'uwu_provider') then
    create role uwu_provider nologin;
  end if;
end
$$;

-- ── what is wanted, and on which terms ───────────────────────────────────

alter table public.ops_desires
  add column if not exists provider text,
  add column if not exists product text,
  add column if not exists region text,
  add column if not exists monthly_cents integer,
  add column if not exists payment text,
  add column if not exists though_handed boolean not null default false,
  add column if not exists waits_for text,
  add column if not exists waits_since timestamptz,
  add column if not exists told_at timestamptz;

alter table public.ops_desires drop constraint if exists ops_desires_terms;
alter table public.ops_desires add constraint ops_desires_terms check (
  num_nonnulls(provider, product, region, monthly_cents, payment) = 0
  or (
    num_nonnulls(provider, product, region, monthly_cents, payment) = 5
    and desired = 'running'
    and char_length(provider) between 1 and 40
    and char_length(product) between 1 and 80
    and char_length(region) between 1 and 40
    and monthly_cents > 0
    and char_length(payment) between 1 and 200
  )
);
alter table public.ops_desires drop constraint if exists ops_desires_handed_end;
alter table public.ops_desires add constraint ops_desires_handed_end check (desired = 'ended' or not though_handed);
alter table public.ops_desires drop constraint if exists ops_desires_waits;
alter table public.ops_desires add constraint ops_desires_waits check (
  num_nonnulls(waits_for, waits_since) in (0, 2) and (waits_for is null or waits_for ~ '^[a-z_]{1,40}$')
);

comment on column public.ops_desires.monthly_cents is
  'The most the server may cost a month, in euro cents. With provider, product, region and payment, the terms an order needs.';
comment on column public.ops_desires.though_handed is
  'The contract ends though the server is not the company''s to manage: a person said so with the wish.';
comment on column public.ops_desires.waits_for is
  'The word of what Rust Ops waits for a person with, since waits_since: its next step on this wish is theirs.';
comment on column public.ops_desires.told_at is
  'When the product was told that this wish waits or is not done. A new wish, or another reason, is told again.';

-- 0036's door, with the terms. A wish written without them keeps a server and buys none.
drop function if exists public.ops_desire(uuid, uuid, bigint, text);
create or replace function public.ops_desire(
  p_server uuid, p_org uuid, p_seen bigint, p_desired text,
  p_provider text default null, p_product text default null, p_region text default null,
  p_monthly_cents integer default null, p_payment text default null, p_though_handed boolean default false
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_current bigint;
begin
  if p_desired is null or p_desired not in ('running', 'ended') then
    raise exception 'a desired state is running or ended, not %', p_desired using errcode = 'invalid_parameter_value';
  end if;
  -- The allocation row first, as every door of the journal: a desired state waits for an advance in flight and is
  -- then judged against the generation it left.
  select a.generation into v_current
    from public.ops_allocations a
   where a.server_id = p_server and a.org_id = p_org
     for no key update;
  if not found then
    return 'unadopted';
  end if;
  if p_seen is distinct from v_current then
    return 'stale';
  end if;
  insert into public.ops_desires as d
    (server_id, org_id, generation, desired, provider, product, region, monthly_cents, payment, though_handed)
  values
    (p_server, p_org, v_current, p_desired, p_provider, p_product, p_region, p_monthly_cents, p_payment, p_though_handed)
  on conflict (server_id) do update
    set generation = excluded.generation, desired = excluded.desired, provider = excluded.provider,
        product = excluded.product, region = excluded.region, monthly_cents = excluded.monthly_cents,
        payment = excluded.payment, though_handed = excluded.though_handed, written_at = now(),
        waits_for = null, waits_since = null, told_at = null;
  return 'written';
end
$$;

create or replace function public.ops_desires_end_follows() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ops_desires d
     set generation = new.generation
   where d.server_id = new.server_id and d.desired = 'ended' and d.generation = old.generation;
  return null;
end
$$;

drop trigger if exists ops_desires_end_follows on public.ops_allocations;
create trigger ops_desires_end_follows after update on public.ops_allocations
  for each row when (new.generation > old.generation) execute function public.ops_desires_end_follows();

-- ── the ceiling ──────────────────────────────────────────────

create table if not exists public.ops_limits (
  only_row           boolean primary key default true check (only_row),
  servers            integer not null check (servers >= 0),
  monthly_cents      integer not null check (monthly_cents >= 0),
  orders_a_day       integer not null check (orders_a_day >= 0),
  orders_a_day_each  integer not null check (orders_a_day_each >= 0),
  ends_a_day         integer not null check (ends_a_day >= 0),
  ends_a_day_each    integer not null check (ends_a_day_each >= 0),
  wipes_a_day        integer not null check (wipes_a_day >= 0),
  written_at         timestamptz not null default now()
);

comment on table public.ops_limits is
  'The most the company buys, ends and wipes at its hosting providers. One row, its owner''s; without it nothing is sent.';
comment on column public.ops_limits.monthly_cents is 'What every server together may cost a month, in euro cents.';
comment on column public.ops_limits.orders_a_day_each is
  'Orders for one organization within 24 hours, with those its provider refused, which leave everyone else''s day.';
comment on column public.ops_limits.ends_a_day_each is 'Ends for one organization within 24 hours, counted the same way.';

alter table public.ops_limits enable row level security;
revoke all on public.ops_limits from public, anon, authenticated, service_role, uwu_ops, uwu_provider;
grant select on public.ops_limits to service_role;

-- ── the receipt ──────────────────────────────────────────────

alter table public.ops_dispatches
  add column if not exists kind text,
  add column if not exists provider text,
  add column if not exists product text,
  add column if not exists region text,
  add column if not exists monthly_cents integer,
  add column if not exists payment text,
  add column if not exists answer text,
  add column if not exists provider_ref text,
  add column if not exists ends_on date,
  add column if not exists answered_at timestamptz,
  add column if not exists found_by uuid,
  add column if not exists found_why text;

-- A receipt from before its terms were kept takes them from its server, its answer from the journal, and no cost.
update public.ops_dispatches d
   set kind = i.kind,
       provider = case when i.kind = 'create' then s.provider end,
       product = case when i.kind = 'create' then coalesce(s.plan, 'unknown') end,
       region = case when i.kind = 'create' then coalesce(s.region, 'unknown') end,
       monthly_cents = case when i.kind = 'create' then 0 end,
       payment = case when i.kind = 'create' then 'before 0061' end,
       answer = case when i.outcome in ('accepted', 'refused') then i.outcome end,
       provider_ref = case when i.outcome = 'accepted' then i.provider_ref end,
       ends_on = case when i.outcome = 'accepted' and i.kind = 'cancel' then i.settled_at::date + 31 end,
       answered_at = i.settled_at
  from public.ops_intents i join public.managed_servers s on s.id = i.server_id
 where i.id = d.intent_id and d.kind is null;

alter table public.ops_dispatches alter column kind set not null;
alter table public.ops_dispatches drop constraint if exists ops_dispatches_kind;
alter table public.ops_dispatches add constraint ops_dispatches_kind check (kind in ('create', 'cancel', 'reinstall'));
alter table public.ops_dispatches drop constraint if exists ops_dispatches_terms;
alter table public.ops_dispatches add constraint ops_dispatches_terms check (
  num_nonnulls(provider, product, region, monthly_cents, payment) = case when kind = 'create' then 5 else 0 end
);
alter table public.ops_dispatches drop constraint if exists ops_dispatches_answer;
alter table public.ops_dispatches add constraint ops_dispatches_answer check (
  (answer is null and answered_at is null and provider_ref is null)
  or (answered_at is not null and coalesce(answer = 'refused', false) and provider_ref is null)
  or (answered_at is not null and coalesce(answer = 'accepted', false)
      and coalesce(char_length(provider_ref) between 1 and 200, false))
);
-- An end is a day the provider named: until then the server runs and is paid for.
alter table public.ops_dispatches drop constraint if exists ops_dispatches_ends_on;
alter table public.ops_dispatches add constraint ops_dispatches_ends_on check (
  (ends_on is not null) = (kind = 'cancel' and coalesce(answer = 'accepted', false))
);
alter table public.ops_dispatches drop constraint if exists ops_dispatches_found;
alter table public.ops_dispatches add constraint ops_dispatches_found check (
  num_nonnulls(found_by, found_why) in (0, 2) and (found_by is null or answer is not null)
  and (found_why is null or char_length(found_why) between 3 and 500)
);

comment on column public.ops_dispatches.answer is
  'What the provider answered, by the program that asked it: accepted, refused, or null while nobody can say.';
comment on column public.ops_dispatches.found_by is
  'The person who looked at the provider and said what became of a command nobody heard the answer to, with why.';

-- A server at a provider is ordered for one allocation.
create unique index if not exists ops_dispatches_one_owner on public.ops_dispatches (provider, provider_ref)
  where kind = 'create' and answer = 'accepted';
create index if not exists idx_ops_dispatches_kind on public.ops_dispatches (kind, dispatched_at);

-- 0048's receipt, with the wish, the terms, the ceiling and the age of an approval. Its words beside theirs:
--   · `unwanted`: the product asks for no such thing under this generation, or gave no terms for it;
--   · `held`: the server is its customer's and the wish does not say its contract ends all the same, or the wipe was
--     approved more than a day ago;
--   · `has-address`: a server is there already, so one more is a person's to ask for, once they took its address off;
--   · `unordered`: no order of this server was accepted, so there is nothing to end or wipe;
--   · `ceiling`: one more would pass what `ops_limits` allows, or no limits are written.
-- A dispatch answers the terms to order on, or the reference of the server to act on.
drop function if exists public.ops_dispatch_once(uuid, bigint, text, integer);
create function public.ops_dispatch_once(p_server uuid, p_generation bigint, p_kind text, p_attempt integer)
returns table (
  verdict text, intent_id bigint, org_id uuid, provider text, product text, region text, monthly_cents integer, reference text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_verdict text;
  v_intent record;
  v_seat record;
  v_wish record;
  v_order record;
  v_address text;
begin
  if p_kind is null or p_kind not in ('create', 'cancel', 'reinstall') then
    raise exception 'a command is create, cancel or reinstall, not %', p_kind using errcode = 'invalid_parameter_value';
  end if;
  -- A count is only right if it sees what the turn before it wrote.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'a receipt is counted under read committed, not %', current_setting('transaction_isolation')
      using errcode = 'invalid_transaction_state';
  end if;
  -- The allocation row first, as every door of the journal: a receipt waits for an advance in flight and then reads
  -- the generation it left, so no order is dispatched under a generation that is being moved on from.
  select a.generation, a.stage, a.moved_at into v_seat
    from public.ops_allocations a where a.server_id = p_server for no key update;
  select i.id, i.org_id, i.outcome, i.leased_until > now() as live into v_intent
    from public.ops_intents i
   where i.server_id = p_server and i.generation = p_generation and i.kind = p_kind and i.attempt = p_attempt;
  if not found then
    return query select 'unreserved'::text, null::bigint, null::uuid, null::text, null::text, null::text, null::integer, null::text;
    return;
  end if;
  select d.desired, d.provider, d.product, d.region, d.monthly_cents, d.payment, d.though_handed into v_wish
    from public.ops_desires d where d.server_id = p_server and d.generation = v_seat.generation;
  select d.provider, d.provider_ref into v_order
    from public.ops_dispatches d join public.ops_intents i on i.id = d.intent_id
   where i.server_id = p_server and d.kind = 'create' and d.answer = 'accepted';
  select s.hostname into v_address from public.managed_servers s where s.id = p_server;

  v_verdict := case
    when exists (select 1 from public.ops_dispatches d where d.intent_id = v_intent.id) then 'repeat'
    -- The stage is read again for the one command that wipes a server: every move out of it is held while a reinstall
    -- is open, so it can only have been moved by a hand that turned that guard off, and nothing is wiped on its word.
    when v_seat.generation <> p_generation then 'stale'
    when p_kind = 'reinstall' and v_seat.stage <> 'restore_approved' then 'stale'
    when v_intent.outcome <> 'reserved' or not v_intent.live then 'unreserved'
    when p_kind = 'reinstall' and v_seat.moved_at < now() - interval '24 hours' then 'held'
    when p_kind = 'create' and (v_wish.desired is distinct from 'running' or v_wish.product is null) then 'unwanted'
    when p_kind = 'create' and v_address is not null then 'has-address'
    when p_kind = 'cancel' and v_wish.desired is distinct from 'ended' then 'unwanted'
    when p_kind = 'cancel' and v_seat.stage <> 'managed' and not v_wish.though_handed then 'held'
    when p_kind <> 'create' and v_order.provider_ref is null then 'unordered'
  end;
  if v_verdict is null then
    -- One lock for every server: two orders at once are counted one after the other. It is taken last, after the
    -- allocation, and held to the end of the transaction, which is this one statement.
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('public.ops_limits', 0));
    v_verdict := case
      when public.ops_within_limits(p_kind, v_intent.org_id, coalesce(v_wish.monthly_cents, 0)) then 'dispatch'
      else 'ceiling'
    end;
  end if;
  if v_verdict <> 'dispatch' then
    return query select v_verdict, v_intent.id::bigint, v_intent.org_id::uuid, null::text, null::text, null::text, null::integer, null::text;
    return;
  end if;
  if p_kind = 'create' then
    insert into public.ops_dispatches (intent_id, org_id, kind, provider, product, region, monthly_cents, payment)
    values (v_intent.id, v_intent.org_id, p_kind, v_wish.provider, v_wish.product, v_wish.region, v_wish.monthly_cents, v_wish.payment);
    return query select 'dispatch'::text, v_intent.id::bigint, v_intent.org_id::uuid, v_wish.provider::text,
      v_wish.product::text, v_wish.region::text, v_wish.monthly_cents::integer, null::text;
  else
    insert into public.ops_dispatches (intent_id, org_id, kind) values (v_intent.id, v_intent.org_id, p_kind);
    return query select 'dispatch'::text, v_intent.id::bigint, v_intent.org_id::uuid, v_order.provider::text,
      null::text, null::text, null::integer, v_order.provider_ref::text;
  end if;
end
$$;

-- Whether one more command of `p_kind` stays within what the owner of the limits wrote. A command counts from its
-- receipt until its provider refuses it, and in its own organization's day after that too: what is refused to one of
-- them, again and again, takes nothing from another. What is kept and paid for is every server ordered, but one the
-- provider turned down and one whose last day, as the provider named it, is over.
create or replace function public.ops_within_limits(p_kind text, p_org uuid, p_monthly_cents integer) returns boolean
language sql
stable
set search_path = ''
as $$
  with today as (
    select count(*) filter (where d.answer is distinct from 'refused') as every,
           count(*) filter (where d.org_id = p_org) as theirs
      from public.ops_dispatches d
     where d.kind = p_kind and d.dispatched_at > now() - interval '24 hours'
  ), kept as (
    select count(*) as servers, coalesce(sum(d.monthly_cents), 0) as cents
      from public.ops_dispatches d join public.ops_intents i on i.id = d.intent_id
     where p_kind = 'create' and d.kind = 'create' and d.answer is distinct from 'refused'
       and not exists (
         select 1 from public.ops_dispatches e join public.ops_intents o on o.id = e.intent_id
          where o.server_id = i.server_id and e.kind = 'cancel' and e.answer = 'accepted'
            and e.ends_on < current_date)
  )
  select coalesce((
    select case p_kind
             when 'create' then today.every < l.orders_a_day and today.theirs < l.orders_a_day_each
                                and kept.servers < l.servers and kept.cents + p_monthly_cents <= l.monthly_cents
             when 'cancel' then today.every < l.ends_a_day and today.theirs < l.ends_a_day_each
             when 'reinstall' then today.every < l.wipes_a_day
           end
      from public.ops_limits l, today, kept), false);
$$;

-- What the provider answered a command that left: true once it is written, or when it said the same before. An answer
-- is written once: a later one that differs is false, and is a person's to look at.
create or replace function public.ops_dispatch_answer(p_intent bigint, p_answer text, p_reference text, p_ends_on date default null)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_answer is null or p_answer not in ('accepted', 'refused') then
    raise exception 'a provider''s answer is accepted or refused, not %', p_answer using errcode = 'invalid_parameter_value';
  end if;
  update public.ops_dispatches d
     set answer = p_answer, provider_ref = p_reference, ends_on = p_ends_on, answered_at = now()
   where d.intent_id = p_intent and d.answer is null;
  return exists (
    select 1 from public.ops_dispatches d
     where d.intent_id = p_intent and d.answer = p_answer and d.provider_ref is not distinct from p_reference);
end
$$;

-- Takes back the receipt of a command that did not leave after all: true once there is none. One that was answered
-- stands, for its provider heard it.
create or replace function public.ops_dispatch_back(p_intent bigint) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.ops_dispatches d where d.intent_id = p_intent and d.answer is null;
  return not exists (select 1 from public.ops_dispatches d where d.intent_id = p_intent);
end
$$;

-- Every command of a server and how far it got: what the program that holds the provider's key knows of it when it is
-- asked what became of one. `sent` is that a receipt let it go.
create or replace function public.ops_dispatches_of(p_server uuid)
returns table (
  intent_id bigint, generation bigint, kind text, attempt integer, outcome text, sent boolean, answer text, reference text,
  dispatched_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select i.id, i.generation, i.kind, i.attempt::integer, i.outcome, d.intent_id is not null, d.answer, d.provider_ref, d.dispatched_at
    from public.ops_intents i left join public.ops_dispatches d on d.intent_id = i.id
   where i.server_id = p_server
   order by i.id;
$$;

-- The provider's address of a server, which its customer's page reads from its record. False when it was there already.
create or replace function public.ops_server_address(p_server uuid, p_address inet) returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_address is null or masklen(p_address) <> (case family(p_address) when 4 then 32 else 128 end) then
    raise exception 'a server''s address is one host''s' using errcode = 'invalid_parameter_value';
  end if;
  update public.managed_servers s
     set hostname = host(p_address)
   where s.id = p_server and s.hostname is distinct from host(p_address)
     and exists (select 1 from public.ops_allocations a where a.server_id = s.id);
  return found;
end
$$;

-- What became of a command nobody heard the answer to, as `p_by` found it at the provider, with why they say so. It is
-- written on the receipt and in the journal at once: `written`, `settled` (an answer came, or someone said so first),
-- `unsent` (no receipt: it never left, and Rust Ops settles it by itself) or `unknown` (the journal has no such
-- command). Its owner calls it, by hand.
create or replace function public.ops_dispatch_found(
  p_intent bigint, p_answer text, p_reference text, p_ends_on date, p_by uuid, p_why text
) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_server uuid;
begin
  if p_by is null or p_why is null or p_answer is null or p_answer not in ('accepted', 'refused') then
    raise exception 'a word on a command says accepted or refused, who looked and why' using errcode = 'invalid_parameter_value';
  end if;
  select i.server_id into v_server from public.ops_intents i where i.id = p_intent;
  if not found then
    return 'unknown';
  end if;
  perform 1 from public.ops_allocations a where a.server_id = v_server for no key update;
  if not exists (select 1 from public.ops_dispatches d where d.intent_id = p_intent) then
    return 'unsent';
  end if;
  update public.ops_dispatches d
     set answer = p_answer, provider_ref = p_reference, ends_on = p_ends_on, answered_at = now(), found_by = p_by, found_why = p_why
   where d.intent_id = p_intent and d.answer is null
     and exists (select 1 from public.ops_intents i where i.id = p_intent and i.outcome = 'unknown');
  if not found then
    return 'settled';
  end if;
  update public.ops_intents i
     set outcome = p_answer, provider_ref = coalesce(p_reference, i.provider_ref), settled_at = now()
   where i.id = p_intent;
  return 'written';
end
$$;

-- 0033's door, held to the receipt: Rust Ops writes that a command was accepted or refused only as its sender heard it.
-- `turned_down` is a command that never left: with no receipt its attempt was not used, so its row goes, and the same
-- attempt may be reserved again.
create or replace function public.ops_settle(p_intent bigint, p_claim bigint, p_outcome text, p_provider_ref text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_server uuid;
  v_kind text;
  v_sent record;
  v_left boolean;
begin
  if p_outcome is null or p_outcome not in ('accepted', 'refused', 'unknown', 'turned_down') then
    raise exception 'an outcome is accepted, refused, unknown or turned_down, not %', p_outcome
      using errcode = 'invalid_parameter_value';
  end if;
  select i.server_id, i.kind into v_server, v_kind from public.ops_intents i where i.id = p_intent;
  if not found then
    return false;
  end if;
  perform 1 from public.ops_allocations a where a.server_id = v_server for no key update;
  select d.answer, d.provider_ref into v_sent from public.ops_dispatches d where d.intent_id = p_intent;
  v_left := found;
  if p_outcome = 'turned_down' then
    if v_left then
      raise exception 'command % (%) has a receipt: it was not turned down before it left', p_intent, v_kind
        using errcode = 'check_violation';
    end if;
    delete from public.ops_intents i
     where i.id = p_intent and i.claim_version = p_claim and i.leased_until > now() and i.outcome in ('reserved', 'unknown');
    return found;
  end if;
  update public.ops_intents i
     set outcome = p_outcome,
         provider_ref = coalesce(p_provider_ref, i.provider_ref),
         settled_at = case when p_outcome in ('accepted', 'refused') then now() end
   where i.id = p_intent
     and i.claim_version = p_claim
     and i.leased_until > now()
     and (i.outcome = 'reserved' or (i.outcome = 'unknown' and p_outcome <> 'unknown'));
  if not found then
    return false;
  end if;
  if p_outcome in ('accepted', 'refused') and (v_sent.answer is distinct from p_outcome
                                               or (p_outcome = 'accepted' and p_provider_ref is distinct from v_sent.provider_ref)) then
    raise exception 'the receipt of command % (%) does not say it was % under this reference', p_intent, v_kind, p_outcome
      using errcode = 'check_violation';
  end if;
  return true;
end
$$;

-- An attempt given back is a word of the journal like any other, so the server's row is drawn after it (0057).
create or replace function public.ops_server_drawn() returns trigger
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
declare
  v_server uuid := case tg_op when 'DELETE' then old.server_id else new.server_id end;
begin
  begin
    perform public.ops_server_draw(v_server);
  exception when others then
    raise warning 'server %: its row was not drawn from the journal: % (%)', v_server, sqlerrm, sqlstate;
  end;
  return null;
end
$$;

drop trigger if exists trg_ops_server_undrawn on public.ops_intents;
create trigger trg_ops_server_undrawn
  after delete on public.ops_intents
  for each row execute function public.ops_server_drawn();

-- ── what a person is needed for ────────────────────────────────────────

-- What Rust Ops waits for a person with, on the wish it read under the generation `p_seen`; no word once it waits no
-- more. Only a change is written, and `false` says there was none, or that the wish has moved on.
create or replace function public.ops_desire_waits(p_server uuid, p_seen bigint, p_for text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.ops_desires d
     set waits_for = p_for,
         waits_since = case when p_for is not null then now() end,
         told_at = null
   where d.server_id = p_server and d.generation = p_seen and d.waits_for is distinct from p_for;
  return found;
end
$$;

-- The wishes a person has to look at, the hundred oldest, each told once: one Rust Ops waits with, at once, and one
-- written so many hours ago whose order or whose end the provider has not taken, whatever kept it. A server that was
-- never ordered has no contract to end.
create or replace function public.ops_desires_undone(p_hours integer)
returns table (server_id uuid, org_id uuid, desired text, waits_for text, since timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_hours is null or p_hours < 1 then
    raise exception 'a wish is late after an hour at the least, not %', coalesce(p_hours::text, 'null')
      using errcode = 'invalid_parameter_value';
  end if;
  return query
  with due as (
    select d.server_id
      from public.ops_desires d
     cross join lateral (
       select coalesce(bool_or(i.kind = 'create' and i.outcome = 'accepted'), false) as ordered,
              coalesce(bool_or(i.kind = 'create' and i.outcome <> 'refused'), false) as may_be_ordered,
              coalesce(bool_or(i.kind = 'cancel' and i.outcome = 'accepted'), false) as ended
         from public.ops_intents i
        where i.server_id = d.server_id
     ) o
     where d.told_at is null
       and (
         d.waits_for is not null
         or (
           d.written_at <= clock_timestamp() - make_interval(hours => p_hours)
           and case d.desired when 'running' then not o.ordered else o.may_be_ordered and not o.ended end
         )
       )
     order by coalesce(d.waits_since, d.written_at), d.server_id
     limit 100
       for no key update of d skip locked
  ), told as (
    update public.ops_desires d set told_at = clock_timestamp()
      from due
     where d.server_id = due.server_id
    returning d.server_id, d.org_id, d.desired, d.waits_for, coalesce(d.waits_since, d.written_at) as since
  )
  select t.server_id, t.org_id, t.desired, t.waits_for, t.since from told t order by t.since, t.server_id;
end
$$;

-- ── who calls what ─────────────────────────────────────────────

revoke execute on function
  public.ops_desire(uuid, uuid, bigint, text, text, text, text, integer, text, boolean),
  public.ops_desires_end_follows(),
  public.ops_desire_waits(uuid, bigint, text),
  public.ops_desires_undone(integer),
  public.ops_within_limits(text, uuid, integer),
  public.ops_dispatch_once(uuid, bigint, text, integer),
  public.ops_dispatch_answer(bigint, text, text, date),
  public.ops_dispatch_back(bigint),
  public.ops_dispatches_of(uuid),
  public.ops_server_address(uuid, inet),
  public.ops_dispatch_found(bigint, text, text, date, uuid, text),
  public.ops_settle(bigint, bigint, text, text),
  public.ops_agent_open(uuid, bigint, integer)
  from public, anon, authenticated, service_role, uwu_ops, uwu_provider;
grant execute on function
  public.ops_settle(bigint, bigint, text, text),
  public.ops_desire_waits(uuid, bigint, text)
to uwu_ops;
grant execute on function public.ops_desires_undone(integer) to service_role;
grant execute on function
  public.ops_dispatch_once(uuid, bigint, text, integer),
  public.ops_dispatch_answer(bigint, text, text, date),
  public.ops_dispatch_back(bigint),
  public.ops_dispatches_of(uuid),
  public.ops_server_address(uuid, inet),
  public.ops_agent_open(uuid, bigint, integer),
  public.ops_host_seen(uuid)
to uwu_provider;

commit;

-- ── after it ran: supabase/checks/after-0061.sql, one row, every column `true` ──────────────
