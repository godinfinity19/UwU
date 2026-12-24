-- ============================================================================
-- 0036: what the product wants of each server Rust Ops manages, the list its runner works from (ADR-191).
--
-- Rust Ops' runner steps a server only when the product wants something of it: the server running, or no server. Each
-- desired state is one row here, written under the generation of the server's management authority (0033) that its
-- writer saw, and only under that one (compare-and-set): a desired state written before a handoff never drives a
-- command after it, and one named for a generation the server has not reached cannot wait here for it. A desired
-- state is written over, never added to: the runner works from the latest, and the journal keeps what was ordered.
--
-- The door, `ops_desire`, locks the server's allocation row first, as every door of the journal does, so a desired
-- state and an advance take turns (raced on a real Postgres, `npm run runtime:test:postgres`). It answers `written`,
-- `stale` (the server's generation is not the one the caller saw) or `unadopted` (no such server in the journal under
-- that organization, so a caller learns nothing of another organization's servers).
--
-- Who holds it: Rust Ops reads the desired states as `uwu_ops` and writes none, since an executor that chose its own
-- work would be its own authority; the server reads them too. Nobody calls the door yet but the tables' owner, by
-- hand: the product's writer comes with the purchase flow and a cap on what it may spend (W-236). No key a page or the
-- anonymous visitor holds reaches either.
--
-- Expand only: nothing writes a desired state until the owner does, and the runner runs nowhere yet.
-- Undo:
--   drop function public.ops_desire(uuid, uuid, bigint, text); drop table public.ops_desires;
-- ============================================================================

begin;

create table if not exists public.ops_desires (
  server_id   uuid primary key,
  org_id      uuid not null,
  generation  bigint not null check (generation >= 1),
  desired     text not null check (desired in ('running', 'ended')),
  written_at  timestamptz not null default now(),
  constraint ops_desires_allocation foreign key (server_id, org_id)
    references public.ops_allocations (server_id, org_id) on delete restrict
);

comment on table public.ops_desires is
  'What the product wants of a server Rust Ops manages, written under the generation of its authority the writer saw.';

alter table public.ops_desires enable row level security;

revoke all on public.ops_desires from anon, authenticated, service_role, uwu_ops;
grant select on public.ops_desires to service_role, uwu_ops;

-- `uwu_ops` does not bypass row-level security: without a policy it would read an empty list.
drop policy if exists ops_desires_read_by_ops on public.ops_desires;
create policy ops_desires_read_by_ops on public.ops_desires for select to uwu_ops using (true);

create or replace function public.ops_desire(p_server uuid, p_org uuid, p_seen bigint, p_desired text)
returns text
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
  insert into public.ops_desires (server_id, org_id, generation, desired)
  values (p_server, p_org, v_current, p_desired)
  on conflict (server_id) do update
    set generation = excluded.generation, desired = excluded.desired, written_at = now();
  return 'written';
end
$$;

revoke execute on function public.ops_desire(uuid, uuid, bigint, text) from public, anon, authenticated, service_role, uwu_ops;

commit;
