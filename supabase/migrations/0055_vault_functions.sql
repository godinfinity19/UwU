-- ============================================================================
-- 0055: the company's side of Vault (MASTER-PLAN §8, ADR-225, W-318).
--
-- A function is sold by the call: a consumer (a program on a customer's server, or a customer standing alone) asks
-- under a grant of its own, and the call is reserved, run and settled once. The rules are TypeScript
-- (`lib/vault-functions/ledger.ts`); the database holds what a rule cannot hold from outside:
--   · every write of a consumer's records moves that consumer's revision, and `vault_write` answers `stale` when it is
--     not the one its caller decided from. `vault_view` reads the records, the revision and the moment as one. So two
--     calls at one moment never both take the last units;
--   · a reservation is also refused `stale` when its grant or its consumer ended or was revoked since the view;
--   · a grant hangs from a consumer of its own organization, and a call from a grant of its own consumer: keys say so;
--   · a call that is released or forgotten never changes again, a settled one only empties its answer, and what a
--     call was (digest, grant, function, units) never changes at all: a trigger says so to every writer;
--   · what was asked is never kept. An answer is kept seven days, then emptied (`forgotten`).
--
-- An account's erasure (ADR-195): all three tables go with their organization.
--
-- Who holds it: the server reads the tables and writes them through the doors alone. No key a page or the anonymous
-- visitor holds reaches any of them.
--
-- Expand only: nothing calls the doors until an operator issues the first consumer and the door's setting is on.
-- Undo:
--   begin;
--   set local lock_timeout = '5s';
--   drop function public.vault_view(uuid, uuid, text);
--   drop function public.vault_write(uuid, uuid, bigint, jsonb);
--   drop function public.vault_consumer_issue(uuid, uuid, text, text, text, uuid);
--   drop function public.vault_consumer_revoke(uuid, uuid);
--   drop function public.vault_grant_issue(uuid, uuid, uuid, text, integer, bigint, timestamptz, uuid);
--   drop function public.vault_grant_revoke(uuid, uuid);
--   drop function public.vault_tell_waiting(text[], integer);
--   drop table public.vault_invocations, public.vault_grants, public.vault_consumers;
--   drop function public.vault_invocation_frozen();
--   commit;
-- ============================================================================

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.organizations') is null then
    raise exception '0055 runs after 0001: a consumer belongs to an organization'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

create table if not exists public.vault_consumers (
  id             uuid primary key,
  org_id         uuid not null references public.organizations (id) on delete cascade,
  name           text not null check (char_length(name) between 1 and 80),
  kind           text not null check (kind in ('server', 'standalone')),
  secret_digest  text not null check (secret_digest ~ '^[0-9a-f]{64}$'),
  issued_by      uuid not null,
  issued_at      timestamptz not null default clock_timestamp(),
  revoked_at     timestamptz,
  revision       bigint not null default 1 check (revision > 0),
  constraint vault_consumers_tenant unique (org_id, id)
);

create table if not exists public.vault_grants (
  id            uuid primary key,
  org_id        uuid not null references public.organizations (id) on delete cascade,
  consumer_id   uuid not null,
  function_id   text not null check (function_id ~ '^vault://[a-z0-9-]{1,30}/[a-z0-9-]{1,30}$'),
  version       integer not null check (version > 0),
  budget_units  bigint not null check (budget_units between 1 and 1000000000),
  expires_at    timestamptz not null,
  issued_by     uuid not null,
  issued_at     timestamptz not null default clock_timestamp(),
  revoked_at    timestamptz,
  constraint vault_grants_consumer foreign key (org_id, consumer_id)
    references public.vault_consumers (org_id, id) on delete cascade,
  constraint vault_grants_tenant unique (org_id, consumer_id, id)
);

create table if not exists public.vault_invocations (
  org_id       uuid not null references public.organizations (id) on delete cascade,
  consumer_id  uuid not null,
  request_id   text not null check (request_id ~ '^[A-Za-z0-9_-]{8,64}$'),
  fingerprint  text not null check (fingerprint ~ '^[0-9a-f]{64}$'),
  grant_id     uuid not null,
  function_id  text not null,
  version      integer not null,
  units        integer not null check (units > 0),
  expires_at   timestamptz not null,
  state        text not null check (state in ('running', 'unresolved', 'settled', 'released', 'forgotten')),
  output       jsonb check (pg_column_size(output) <= 16384),
  why          text check (why in ('failed', 'bad-output')),
  started_at   timestamptz not null default clock_timestamp(),
  ended_at     timestamptz,
  resolved_by  text check (char_length(resolved_by) between 1 and 80),
  told_at      timestamptz,
  constraint vault_invocations_address primary key (org_id, consumer_id, request_id),
  constraint vault_invocations_grant foreign key (org_id, consumer_id, grant_id)
    references public.vault_grants (org_id, consumer_id, id) on delete cascade,
  constraint vault_invocations_ended check ((state in ('running', 'unresolved')) = (ended_at is null)),
  constraint vault_invocations_answer check ((state = 'settled') = (output is not null)),
  constraint vault_invocations_why check ((state = 'released') = (why is not null)),
  constraint vault_invocations_resolver check (resolved_by is null or ended_at is not null)
);

create index if not exists vault_grants_by_consumer on public.vault_grants (org_id, consumer_id);
create index if not exists vault_invocations_by_grant on public.vault_invocations (org_id, consumer_id, grant_id);
-- the minute's reconciler reads these two, and nothing else of the ledger
create index if not exists vault_invocations_open on public.vault_invocations (expires_at)
  where state in ('running', 'unresolved');
create index if not exists vault_invocations_kept on public.vault_invocations (ended_at) where state = 'settled';

comment on table public.vault_consumers is
  'Who may call a Vault function: a program known by the digest of its secret. Written only through the vault doors.';
comment on column public.vault_consumers.revision is
  'Moved by every write of this consumer''s records; a decision made from an older one is refused.';
comment on table public.vault_grants is
  'A consumer''s own right to one version of one function, with a budget and an end. Written only through the doors.';
comment on table public.vault_invocations is
  'One row for each call: reserved, run and settled once. What was asked is never kept.';
comment on column public.vault_invocations.resolved_by is
  'Who said how the call ended when it did not end by itself; null when it did.';
comment on column public.vault_invocations.told_at is
  'When a call that waits for a person was written to the log, so that it is told once.';

alter table public.vault_consumers enable row level security;
alter table public.vault_grants enable row level security;
alter table public.vault_invocations enable row level security;

revoke all on public.vault_consumers, public.vault_grants, public.vault_invocations from anon, authenticated, service_role;
grant select on public.vault_consumers, public.vault_grants, public.vault_invocations to service_role;

create or replace function public.vault_invocation_frozen()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.org_id, new.consumer_id, new.request_id, new.fingerprint, new.grant_id, new.function_id, new.version,
      new.units, new.expires_at, new.started_at)
     is distinct from
     (old.org_id, old.consumer_id, old.request_id, old.fingerprint, old.grant_id, old.function_id, old.version,
      old.units, old.expires_at, old.started_at) then
    raise exception 'what a call was never changes' using errcode = 'integrity_constraint_violation';
  end if;
  if old.state in ('released', 'forgotten')
     or (old.state = 'settled' and new.state <> 'forgotten')
     or (old.state = 'unresolved' and new.state = 'running') then
    raise exception 'a call that is % stays so', old.state using errcode = 'integrity_constraint_violation';
  end if;
  return new;
end
$$;

revoke execute on function public.vault_invocation_frozen() from public, anon, authenticated, service_role;

drop trigger if exists vault_invocations_frozen on public.vault_invocations;
create trigger vault_invocations_frozen before update on public.vault_invocations
  for each row execute function public.vault_invocation_frozen();

-- One consumer's records at one moment: the database's own clock, the revision a write must name, its grants, the call
-- at this request id and the units each grant's calls hold. `stable`, so that all of it is one snapshot.
create or replace function public.vault_view(p_org uuid, p_consumer uuid, p_request text)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'now', floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'revision', c.revision,
    'grants', coalesce((select jsonb_agg(jsonb_build_object(
        'id', g.id, 'fn', g.function_id, 'version', g.version, 'budgetUnits', g.budget_units,
        'expiresAt', round(extract(epoch from g.expires_at) * 1000)::bigint,
        'revoked', g.revoked_at is not null or c.revoked_at is not null) order by g.expires_at, g.id)
      from public.vault_grants g where g.org_id = c.org_id and g.consumer_id = c.id), '[]'::jsonb),
    'existing', (select jsonb_build_object(
        'requestId', i.request_id, 'fingerprint', i.fingerprint, 'grant', i.grant_id, 'fn', i.function_id,
        'version', i.version, 'units', i.units, 'state', i.state, 'output', i.output, 'why', i.why,
        'expiresAt', round(extract(epoch from i.expires_at) * 1000)::bigint,
        'endedAt', round(extract(epoch from i.ended_at) * 1000)::bigint, 'resolvedBy', i.resolved_by)
      from public.vault_invocations i
      where i.org_id = c.org_id and i.consumer_id = c.id and i.request_id = p_request),
    'used', coalesce((select jsonb_object_agg(u.grant_id, u.units) from (
        select i.grant_id, sum(i.units) as units from public.vault_invocations i
        where i.org_id = c.org_id and i.consumer_id = c.id and i.state <> 'released'
        group by i.grant_id) u), '{}'::jsonb))
  from public.vault_consumers c
  where c.org_id = p_org and c.id = p_consumer
$$;

-- Write one call's record, while the consumer is still at the revision the decision was made from. It answers
-- `written`, or `stale` and nothing is written: the caller reads again and decides again.
create or replace function public.vault_write(p_org uuid, p_consumer uuid, p_seen bigint, p_record jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision bigint;
  v_revoked  boolean;
  v_request  text := p_record->>'requestId';
  v_state    text := p_record->>'state';
  v_ended    timestamptz := to_timestamp((p_record->>'endedAt')::numeric / 1000);
begin
  select c.revision, c.revoked_at is not null into v_revision, v_revoked
    from public.vault_consumers c where c.org_id = p_org and c.id = p_consumer for no key update;
  if not found or p_seen is distinct from v_revision then
    return 'stale';
  end if;

  if exists (select 1 from public.vault_invocations i
             where i.org_id = p_org and i.consumer_id = p_consumer and i.request_id = v_request) then
    update public.vault_invocations i
       set state = v_state,
           output = case when v_state = 'settled' then p_record->'output' end,
           why = p_record->>'why',
           ended_at = v_ended,
           resolved_by = p_record->>'resolvedBy'
     where i.org_id = p_org and i.consumer_id = p_consumer and i.request_id = v_request;
  else
    -- a new reservation stands on a right that has not ended since the view it was decided from
    if v_revoked or not exists (select 1 from public.vault_grants g
                                where g.org_id = p_org and g.consumer_id = p_consumer
                                  and g.id = (p_record->>'grant')::uuid
                                  and g.revoked_at is null and g.expires_at > clock_timestamp()) then
      return 'stale';
    end if;
    insert into public.vault_invocations
      (org_id, consumer_id, request_id, fingerprint, grant_id, function_id, version, units, expires_at, state)
    values
      (p_org, p_consumer, v_request, p_record->>'fingerprint', (p_record->>'grant')::uuid, p_record->>'fn',
       (p_record->>'version')::integer, (p_record->>'units')::integer,
       to_timestamp((p_record->>'expiresAt')::numeric / 1000), v_state);
  end if;

  update public.vault_consumers c set revision = c.revision + 1 where c.id = p_consumer;
  return 'written';
end
$$;

create or replace function public.vault_consumer_issue(
  p_consumer uuid, p_org uuid, p_name text, p_kind text, p_digest text, p_by uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.vault_consumers (id, org_id, name, kind, secret_digest, issued_by)
  values (p_consumer, p_org, p_name, p_kind, p_digest, p_by)
  on conflict (id) do nothing;
  return case when found then 'issued' else 'taken' end;
end
$$;

create or replace function public.vault_consumer_revoke(p_org uuid, p_consumer uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.vault_consumers c
     set revoked_at = coalesce(c.revoked_at, clock_timestamp()), revision = c.revision + 1
   where c.org_id = p_org and c.id = p_consumer;
  return case when found then 'revoked' else 'unknown' end;
end
$$;

create or replace function public.vault_grant_issue(
  p_grant uuid, p_org uuid, p_consumer uuid, p_function text, p_version integer, p_budget bigint,
  p_expires timestamptz, p_by uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.vault_consumers c set revision = c.revision + 1
   where c.org_id = p_org and c.id = p_consumer and c.revoked_at is null;
  if not found then
    return 'unknown';
  end if;
  insert into public.vault_grants (id, org_id, consumer_id, function_id, version, budget_units, expires_at, issued_by)
  values (p_grant, p_org, p_consumer, p_function, p_version, p_budget, p_expires, p_by)
  on conflict (id) do nothing;
  return case when found then 'issued' else 'taken' end;
end
$$;

create or replace function public.vault_grant_revoke(p_org uuid, p_grant uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_consumer uuid;
begin
  select g.consumer_id into v_consumer from public.vault_grants g where g.org_id = p_org and g.id = p_grant;
  if not found then
    return 'unknown';
  end if;
  -- the consumer's row first, as every writer takes it, so that a reservation in flight is refused as stale
  update public.vault_consumers c set revision = c.revision + 1 where c.id = v_consumer;
  update public.vault_grants g set revoked_at = coalesce(g.revoked_at, clock_timestamp()) where g.id = p_grant;
  return 'revoked';
end
$$;

-- The calls that wait for a person and were not yet told: each is handed out once. `p_releasable` names the functions
-- the reconciler settles by itself, whose calls never wait for anybody.
create or replace function public.vault_tell_waiting(p_releasable text[], p_limit integer)
returns table (org_id uuid, consumer_id uuid, request_id text, function_id text)
language sql
security definer
set search_path = ''
as $$
  update public.vault_invocations i set told_at = clock_timestamp()
   where (i.org_id, i.consumer_id, i.request_id) in (
     select w.org_id, w.consumer_id, w.request_id from public.vault_invocations w
      where w.state = 'unresolved' and w.told_at is null and not (w.function_id = any (p_releasable))
      order by w.expires_at limit least(greatest(p_limit, 0), 100)
      for update skip locked)
  returning i.org_id, i.consumer_id, i.request_id, i.function_id
$$;

do $$
declare
  door text;
begin
  foreach door in array array[
    'public.vault_view(uuid, uuid, text)',
    'public.vault_write(uuid, uuid, bigint, jsonb)',
    'public.vault_consumer_issue(uuid, uuid, text, text, text, uuid)',
    'public.vault_consumer_revoke(uuid, uuid)',
    'public.vault_grant_issue(uuid, uuid, uuid, text, integer, bigint, timestamptz, uuid)',
    'public.vault_grant_revoke(uuid, uuid)',
    'public.vault_tell_waiting(text[], integer)']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated, service_role', door);
    execute format('grant execute on function %s to service_role', door);
  end loop;
end
$$;

commit;
