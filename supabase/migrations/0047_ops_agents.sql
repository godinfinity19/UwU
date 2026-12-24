-- ============================================================================
-- 0047: which host may speak as a managed server's agent (ADR-206, V6 plan §4 and §6, W-221).
--
-- The agent on a customer's server asks the product what the server should run, so the product must know that the one
-- asking is the host it prepared, and must stop knowing it the moment the server is its customer's. One row here is one
-- admission, from the token that opens it to the host it let in and the end of it:
--   · `ops_agent_open` gives the product's server a token for one server under one generation, good for a day at most,
--     and keeps only its digest. The token rides to the host with the provider's own first-boot data, in the order the
--     hosting door sends; a new one ends the last;
--   · `ops_agent_enroll` lets in the host that brings it, by a public key the host made itself: no secret of the
--     host's is ever sent. A token lets one key in, once, only while the company alone holds the host. The same key
--     asking again is answered again, since its first answer may have been lost, and any other finds the token spent. It
--     outlives a generation as the host does: what ends it is the server's passing to its customer, below;
--   · `ops_agent_standing` says which server a key speaks for and that server's generation now, so a host kept through
--     a handover its owner cancelled goes on under the new one;
--   · `ops_agent_end` ends whatever a server has, host and open token both. The row that moves a server to its customer
--     ends them in the same transaction, by Rust Ops' door or by hand: a customer holding Root can copy a key, and a
--     key that ended is never let in again, on this server or another;
--   · `ops_agents_unclaimed` ends the tokens that ran out with nobody let in and names the servers they were for, each
--     once, so a person hears of a server the company holds without its agent.
-- The digest is no use as a token: the door that enrolls takes the token itself.
--
-- Expand only: a table, six functions and a trigger. Nothing calls them while `OPS_AGENT_DOOR` is unset.
-- Undo:
--   drop trigger trg_ops_agents_end on public.ops_allocations;
--   drop function public.ops_agents_end_with_authority(); drop function public.ops_agent_standing(text);
--   drop function public.ops_agent_enroll(uuid, text, text); drop function public.ops_agent_open(uuid, bigint, integer);
--   drop function public.ops_agents_unclaimed(); drop function public.ops_agent_end(uuid);
--   drop table public.ops_agents;
-- ============================================================================

begin;

do $$
begin
  if to_regprocedure('public.ops_authority_edges()') is null then
    raise exception '0047 runs after 0039: no server has a stage of authority yet for a host''s place to end with'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── one admission a row ──────────────────────────────────────────────────────────

create table if not exists public.ops_agents (
  id           uuid primary key default gen_random_uuid(),
  server_id    uuid not null,
  org_id       uuid not null,
  generation   bigint not null check (generation >= 1),
  token_hash   text not null check (token_hash ~ '^[0-9a-f]{64}$'),
  opened_at    timestamptz not null default clock_timestamp(),
  expires_at   timestamptz not null,
  public_key   text check (public_key ~ '^[0-9a-f]{64}$'),
  enrolled_at  timestamptz,
  ended_at     timestamptz,
  constraint ops_agents_token_once unique (token_hash),
  constraint ops_agents_key_once unique (public_key),
  constraint ops_agents_enrolled check ((public_key is null) = (enrolled_at is null)),
  constraint ops_agents_life check (expires_at > opened_at and expires_at <= opened_at + interval '24 hours'),
  constraint ops_agents_allocation foreign key (server_id, org_id)
    references public.ops_allocations (server_id, org_id) on delete restrict
);

-- One host at a time, and one token waiting for the next.
create unique index if not exists ops_agents_one_host on public.ops_agents (server_id)
  where ended_at is null and enrolled_at is not null;
create unique index if not exists ops_agents_one_token on public.ops_agents (server_id)
  where ended_at is null and enrolled_at is null;

comment on table public.ops_agents is
  'The hosts let in as a managed server''s agent, one admission a row: its token''s digest, then the host''s public key, '
  'then its end. Written only through ops_agent_open, ops_agent_enroll, ops_agent_end and ops_agents_unclaimed.';
comment on column public.ops_agents.generation is
  'The generation the token was opened under, for the record; the server''s own says what its host may do now.';

alter table public.ops_agents enable row level security;

revoke all on public.ops_agents from anon, authenticated, service_role, uwu_ops;
grant select on public.ops_agents to service_role;

-- ── the end ──────────────────────────────────────────────────────────────────────

-- End whatever a server has, its host and its open token, and say how many that was.
create or replace function public.ops_agent_end(p_server uuid) returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ended integer;
begin
  -- The allocation row first, as every door of the journal: a host being let in is waited for, then ended too.
  perform 1 from public.ops_allocations a where a.server_id = p_server for no key update;
  update public.ops_agents g set ended_at = clock_timestamp()
   where g.server_id = p_server and g.ended_at is null;
  get diagnostics v_ended = row_count;
  return v_ended;
end
$$;

create or replace function public.ops_agents_end_with_authority() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.ops_agent_end(new.server_id);
  return null;
end
$$;

-- `customer_setup` is reached from `sealed` alone, by the event that says the company's access is gone.
drop trigger if exists trg_ops_agents_end on public.ops_allocations;
create trigger trg_ops_agents_end
  after update of stage on public.ops_allocations
  for each row
  when (new.stage = 'customer_setup' and old.stage = 'sealed')
  execute function public.ops_agents_end_with_authority();

-- ── the server opens it ──────────────────────────────────────────────────────────

-- A token for the next host of a server, under the generation the caller saw: `opened` with the token, said this once,
-- or none and why: `stale` (the generation moved), `held` (the server is its customer's, or on its way there) or
-- `unadopted`. The token before it ends. A rebuild's token is opened before the reinstall that carries it is sent.
create or replace function public.ops_agent_open(p_server uuid, p_generation bigint, p_minutes integer)
returns table (verdict text, token text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org         uuid;
  v_generation  bigint;
  v_stage       text;
  -- 244 random bits of the server's own generator, spread over 32 bytes.
  v_token       bytea := sha256(uuid_send(gen_random_uuid()) || uuid_send(gen_random_uuid()));
begin
  if p_minutes is null or p_minutes not between 1 and 1440 then
    raise exception 'a token is good for 1 to 1440 minutes, not %', coalesce(p_minutes::text, 'null')
      using errcode = 'invalid_parameter_value';
  end if;
  select a.org_id, a.generation, a.stage into v_org, v_generation, v_stage
    from public.ops_allocations a where a.server_id = p_server for no key update;
  if not found then
    return query select 'unadopted'::text, null::text;
    return;
  end if;
  if p_generation is distinct from v_generation then
    return query select 'stale'::text, null::text;
    return;
  end if;
  if v_stage not in ('managed', 'restore_approved', 'rebuilding', 'verifying', 'ready_paused') then
    return query select 'held'::text, null::text;
    return;
  end if;
  update public.ops_agents g set ended_at = clock_timestamp()
   where g.server_id = p_server and g.ended_at is null and g.enrolled_at is null;
  insert into public.ops_agents (server_id, org_id, generation, token_hash, opened_at, expires_at)
  values (p_server, v_org, v_generation, encode(sha256(v_token), 'hex'), now(), now() + make_interval(mins => p_minutes));
  return query select 'opened'::text, encode(v_token, 'hex');
end
$$;

-- ── the host comes in ────────────────────────────────────────────────────────────

-- Let in the host that brings a server's token, by its public key: `enrolled` with the server's generation; `later`
-- while the host is not the company's alone, the token kept; or why never: `unknown` (no such token for this server),
-- `spent` (another key came first), `ended`, `expired` or `reused` (the key was let in before). The host before it ends.
-- A generation that moved refuses nobody: a handover its owner cancelled and a resume after a restore both move it with
-- the server still the company's, and a host refused stops asking.
create or replace function public.ops_agent_enroll(p_server uuid, p_token text, p_key text)
returns table (verdict text, generation bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_generation  bigint;
  v_stage       text;
  v_row         public.ops_agents%rowtype;
  v_refused     text;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' or p_key is null or p_key !~ '^[0-9a-f]{64}$' then
    raise exception 'a token and a key are 32 bytes each, in lowercase hex' using errcode = 'invalid_parameter_value';
  end if;
  select a.generation, a.stage into v_generation, v_stage
    from public.ops_allocations a where a.server_id = p_server for no key update;
  select * into v_row from public.ops_agents g
   where g.server_id = p_server and g.token_hash = encode(sha256(decode(p_token, 'hex')), 'hex');
  if not found then
    return query select 'unknown'::text, null::bigint;
    return;
  end if;
  -- Its first answer may have been lost: the host the token let in is told again, whatever became of the token since.
  if v_row.ended_at is null and v_row.public_key = p_key then
    return query select 'enrolled'::text, v_generation;
    return;
  end if;
  v_refused := case
    when v_row.ended_at is not null then 'ended'
    when v_row.public_key is not null then 'spent'
    when v_row.expires_at <= clock_timestamp() then 'expired'
    when exists (select 1 from public.ops_agents g where g.public_key = p_key) then 'reused'
    when v_stage not in ('managed', 'verifying', 'ready_paused') then 'later'
  end;
  if v_refused is not null then
    return query select v_refused, null::bigint;
    return;
  end if;
  update public.ops_agents g set ended_at = clock_timestamp()
   where g.server_id = p_server and g.ended_at is null and g.enrolled_at is not null;
  update public.ops_agents g set public_key = p_key, enrolled_at = clock_timestamp()
   where g.id = v_row.id;
  return query select 'enrolled'::text, v_generation;
end
$$;

-- The server a key speaks for, and that server's generation now; no row for a key that was never let in or has ended.
create or replace function public.ops_agent_standing(p_key text)
returns table (server_id uuid, generation bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select g.server_id, a.generation
    from public.ops_agents g
    join public.ops_allocations a on a.server_id = g.server_id
   where g.public_key = p_key and g.ended_at is null;
$$;

-- ── the host that never came in ──────────────────────────────────────────────────

-- End the tokens whose time ran out with nobody let in, the oldest hundred, and name the servers they were for: no agent
-- can come in there without another token, so a person looks. One the provider never took, may not have or no longer has
-- is not named, by the journal's own commands. A server its customer holds, or may be about to, is left as it is, its
-- token no use to anyone: the seal's end ends it, and a cancel brings the server back here to be named.
create or replace function public.ops_agents_unclaimed()
returns table (server_id uuid, org_id uuid, generation bigint)
language sql
security definer
set search_path = ''
as $$
  with due as (
    -- The allocation row first, as every door here; a server another door is at is left for the next asking.
    select g.id
      from public.ops_agents g
      join public.ops_allocations a on a.server_id = g.server_id
     where g.ended_at is null and g.enrolled_at is null and g.expires_at <= clock_timestamp()
       and a.stage in ('managed', 'rebuilding', 'verifying', 'ready_paused')
     order by g.expires_at, g.id
     limit 100
       for no key update of a skip locked
  ), ended as (
    update public.ops_agents g set ended_at = clock_timestamp()
      from due
     where g.id = due.id and g.ended_at is null and g.enrolled_at is null
    returning g.server_id, g.org_id, g.generation
  )
  select e.server_id, e.org_id, e.generation
    from ended e
   where not exists (select 1 from public.ops_intents i
                      where i.server_id = e.server_id and i.kind = 'cancel' and i.outcome = 'accepted')
     -- a server with no order of ours here was there before the journal
     and (exists (select 1 from public.ops_intents i
                   where i.server_id = e.server_id and i.kind = 'create' and i.outcome = 'accepted')
          or not exists (select 1 from public.ops_intents i where i.server_id = e.server_id and i.kind = 'create'));
$$;

revoke execute on function
  public.ops_agents_unclaimed(),
  public.ops_agent_end(uuid),
  public.ops_agents_end_with_authority(),
  public.ops_agent_open(uuid, bigint, integer),
  public.ops_agent_enroll(uuid, text, text),
  public.ops_agent_standing(text)
from public, anon, authenticated, service_role, uwu_ops;

grant execute on function public.ops_agent_end(uuid) to uwu_ops;
grant execute on function
  public.ops_agent_open(uuid, bigint, integer),
  public.ops_agent_enroll(uuid, text, text),
  public.ops_agent_standing(text),
  public.ops_agents_unclaimed()
to service_role;

commit;
