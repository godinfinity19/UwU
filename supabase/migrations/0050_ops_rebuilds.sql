-- ============================================================================
-- 0050: a rebuilt server moves on only once the journal has seen its new host (ADR-220, W-220 (٣)).
--
-- A server that comes back is wiped by its provider (0048), and the plan trusts nothing it says of itself until two
-- others agree (`NewVisionRust/MASTER-PLAN.md` §6, steps 5 and 6): the provider reads the machine back, which Rust Ops
-- asks for itself, and the new host proves it booted, which only the journal can say. The proof was there already: the
-- reinstall carries a token (0047) that nothing but the system it installs is given, so whoever brings it is that
-- system. Until now a host that brought it early was told `later` and nothing remembered it came. Here:
--   · `ops_agents.heard_at` keeps when a token was first brought while its server was not the company's alone;
--   · `ops_host_seen` says what the journal has seen of the host the server's present generation waits for: `unseen`;
--     `heard` (its token came back, it can still be let in, and no host let in before it stands); or `let_in`;
--   · `ops_move` answers `unseen`, and moves nothing, for `rebuilding` to `verifying` before the host is heard, and for
--     `verifying` to `ready_paused` before it is let in. The row's trigger holds a hand to the same.
-- What sends such a server to a person (`rebuild_failed`, `restore_failed`), and what a person resumes, stands on
-- nothing: neither is a claim that anything works.
--
-- Expand only: a column, a function, and three bodies replaced.
-- Undo: `ops_authority_held` and `ops_authority_moves_forward` back to 0048's bodies and `ops_agent_enroll` to 0047's,
-- then
--   drop function public.ops_host_seen(uuid);
--   alter table public.ops_agents drop column heard_at;
-- ============================================================================

begin;

-- 0047 and 0048 write the bodies this file replaces, and would put theirs back if they ran after it.
do $$
begin
  if to_regclass('public.ops_intents_reinstalled_once') is null then
    raise exception '0050 runs after 0048: no server is reinstalled yet, so none waits for its new host'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── a host heard before it is let in ─────────────────────────────────────────────

alter table public.ops_agents add column if not exists heard_at timestamptz;

comment on column public.ops_agents.heard_at is
  'When the token was first brought while its server was not the company''s alone: the system the token went to booted. '
  'Null for a host let in at its first asking.';

-- 0047's door, which now keeps that a host came too early.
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
  if v_refused = 'later' then
    update public.ops_agents g set heard_at = clock_timestamp() where g.id = v_row.id and g.heard_at is null;
  end if;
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

-- What the journal has seen of the host a server waits for under its present generation. A host let in before it that
-- still stands is old access nobody ended, so the new one is not yet seen: `unseen`, and a person finds out why.
create or replace function public.ops_host_seen(p_server uuid) returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when exists (select 1 from public.ops_agents g join public.ops_allocations a on a.server_id = g.server_id
                         where g.server_id = p_server and g.ended_at is null and g.enrolled_at is not null
                           and g.generation = a.generation) then 'let_in'
           when exists (select 1 from public.ops_agents g
                         where g.server_id = p_server and g.ended_at is null and g.enrolled_at is not null) then 'unseen'
           when exists (select 1 from public.ops_agents g join public.ops_allocations a on a.server_id = g.server_id
                         where g.server_id = p_server and g.ended_at is null and g.heard_at is not null
                           and g.expires_at > clock_timestamp() and g.generation = a.generation) then 'heard'
           else 'unseen'
         end;
$$;

-- ── the moves that stand on it ───────────────────────────────────────────────────

-- 0048's answer, with the new host: why the journal holds a server back from `p_to`, though the diagram draws the move.
--   · `unsettled`, `sent` and `unsent`: as 0048 says them;
--   · `unseen`: the server would be called rebuilt before the system its reinstall installed was heard, or restored
--     before that host was let in.
-- `verifying` is reached from a person's review too, which stands on nothing. Null when nothing holds it.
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

-- 0048's trigger body, with a word for the host not seen.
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
        else 'while a command reserved for it may still reach its provider'
      end
      using errcode = 'check_violation';
  end if;
  raise exception 'server %: the diagram draws no move from % (revision %, generation %) to % (revision %, generation %)',
    old.server_id, old.stage, old.revision, old.generation, new.stage, new.revision, new.generation
    using errcode = 'check_violation';
end
$$;

-- `create or replace` keeps the grants of 0047 and 0048; they are said again so this file reads whole. Rust Ops asks
-- what was seen before it asks the provider, and reads no token and no key: a word is all it is given.
revoke execute on function
  public.ops_agent_enroll(uuid, text, text),
  public.ops_host_seen(uuid),
  public.ops_authority_held(uuid, text),
  public.ops_authority_moves_forward()
from public, anon, authenticated, service_role, uwu_ops;
grant execute on function public.ops_agent_enroll(uuid, text, text) to service_role;
grant execute on function public.ops_host_seen(uuid) to uwu_ops;

commit;
