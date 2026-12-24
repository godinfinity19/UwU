-- ============================================================================
-- 0035: the receipt the product's hosting door adds before it calls the provider for Rust Ops (ADR-190).
--
-- Rust Ops reserves a command in its journal (0033) and sends it, signed, to the product's door, which calls the
-- provider's adapter. Between the two, a command could arrive twice: a replay inside the signature's minute, or a bug.
-- The door asks this one function first, which in one statement and by the database's clock:
--   · finds the intent the command names, by (server, generation, command, attempt);
--   · answers `repeat` when a receipt for it exists, whatever became of the intent since, so the provider is called
--     once per intent;
--   · answers `stale` when the server's generation moved past the command's, and `unreserved` when the journal holds
--     no such intent, or holds it settled, or its lease ended;
--   · otherwise adds the receipt and answers `dispatch`, with the intent's own organization.
-- It locks the server's allocation row first, as every door of the journal does: two commands at once take turns, the
-- second a repeat, and a receipt waits for an advance in flight rather than dispatching under the generation it ends
-- (both raced on a real Postgres, `npm run runtime:test:postgres`).
--
-- Who holds it: the server calls the function (its key is the door's) and reads the receipts; it writes them only
-- through the function, which runs as its owner, so a receipt is never added without the journal's checks. A receipt is
-- kept for good, as the journal is. No key a page or the anonymous visitor holds reaches either.
--
-- Expand only: nothing calls the function until the door opens, and the door is closed until the owner sets Rust Ops'
-- public key.
-- Undo:
--   drop function public.ops_dispatch_once(uuid, bigint, text, integer); drop table public.ops_dispatches;
-- ============================================================================

begin;

create table if not exists public.ops_dispatches (
  intent_id      bigint primary key references public.ops_intents (id) on delete restrict,
  org_id         uuid not null references public.organizations (id) on delete restrict,
  dispatched_at  timestamptz not null default now()
);

comment on table public.ops_dispatches is
  'One receipt per Rust Ops intent the product''s hosting door passed to the provider, added before the call.';

-- an organization's delete looks here before it goes (the key above restricts it)
create index if not exists idx_ops_dispatches_org on public.ops_dispatches (org_id);

alter table public.ops_dispatches enable row level security;

revoke all on public.ops_dispatches from anon, authenticated, service_role;
grant select on public.ops_dispatches to service_role;

create or replace function public.ops_dispatch_once(p_server uuid, p_generation bigint, p_kind text, p_attempt integer)
returns table (verdict text, intent_id bigint, org_id uuid)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id bigint;
  v_org uuid;
  v_outcome text;
  v_live boolean;
  v_current bigint;
begin
  if p_kind is null or p_kind not in ('create', 'cancel') then
    raise exception 'a command is create or cancel, not %', p_kind using errcode = 'invalid_parameter_value';
  end if;
  -- The allocation row first, as every door of the journal: a receipt waits for an advance in flight and then reads
  -- the generation it left, so no order is dispatched under a generation that is being moved on from.
  select a.generation into v_current from public.ops_allocations a where a.server_id = p_server for no key update;
  select i.id, i.org_id, i.outcome, i.leased_until > now()
    into v_id, v_org, v_outcome, v_live
    from public.ops_intents i
   where i.server_id = p_server and i.generation = p_generation and i.kind = p_kind and i.attempt = p_attempt;
  if not found then
    return query select 'unreserved'::text, null::bigint, null::uuid;
    return;
  end if;
  if exists (select 1 from public.ops_dispatches d where d.intent_id = v_id) then
    return query select 'repeat'::text, v_id, v_org;
    return;
  end if;
  if v_current <> p_generation then
    return query select 'stale'::text, v_id, v_org;
    return;
  end if;
  if v_outcome <> 'reserved' or not v_live then
    return query select 'unreserved'::text, v_id, v_org;
    return;
  end if;
  insert into public.ops_dispatches (intent_id, org_id) values (v_id, v_org);
  return query select 'dispatch'::text, v_id, v_org;
end
$$;

revoke execute on function public.ops_dispatch_once(uuid, bigint, text, integer) from public, anon, authenticated, uwu_ops;
grant execute on function public.ops_dispatch_once(uuid, bigint, text, integer) to service_role;

commit;
