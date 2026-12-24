-- ============================================================================
-- 0051: the moves that are a person's are made through a person's door (ADR-221, W-220 (١), W-276, W-312).
--
-- Of a server's authority, four moves are its owner's alone: a handover asked, a handover or a return called off, a
-- return approved, and management resumed. One more is an operator's: a step of Rust Ops' that failed is looked at, and
-- goes on. Until now `ops_move`, which Rust Ops holds, would have made any of them, and nobody else had a way to. Here:
--   · `ops_ask` is the owner's door. It is called with the owner's own session, so the database itself reads who asks:
--     an owner of the server's organization, signed in within ten minutes for whatever begins something. The move is
--     made in that one call, under the same lock, diagram and guards as every other, and who asked is kept with it;
--   · `ops_resume` is the operator's: it sends a failed setup, rebuild or check on, by the name of who looked. The
--     token its new host is waited by is given a day more, since the first day was spent before a person came;
--   · `ops_reinstall_found` is the operator's word on a reinstall whose answer never came and whose provider does not
--     say: they looked at the server there. It settles that reinstall and nothing else;
--   · `ops_move` refuses all five to Rust Ops, so no program of ours takes a server from its owner or gives one back.
-- A host that brings its token too late, while the server still waits for it, is told to come later instead of never: a
-- person may still give the token its day.
--
-- NOBODY IS GRANTED `ops_ask` HERE. Its grant is the switch, given in a migration of its own once the page that asks
-- is approved and what follows the seal is built:
--   grant execute on function public.ops_ask(uuid, bigint, text) to authenticated;
--
-- Expand only: two columns, seven functions, three bodies replaced, one check widened.
-- Undo: `ops_move` back to 0042's body, `ops_agent_enroll` to 0050's and `ops_agents_unclaimed` to 0047's, then
--   drop function public.ops_ask(uuid, bigint, text), public.ops_resume(uuid, uuid, bigint, uuid),
--     public.ops_reinstall_found(uuid, uuid, bigint, uuid, boolean), public.ops_signed_in_lately(),
--     public.ops_move_by(uuid, bigint, text, text, uuid), public.ops_leads_to(text, text),
--     public.ops_is_a_persons(text, text);
--   alter table public.ops_authority_moves drop column asked_by;
--   alter table public.ops_intents drop column found_by;
--   and, once no token was given a day more, `ops_agents_life` back to 0047's.
-- ============================================================================

begin;

-- 0050 writes a body this file replaces, and would put its own back if it ran after it.
do $$
begin
  if to_regprocedure('public.ops_host_seen(uuid)') is null then
    raise exception '0051 runs after 0050: no rebuilt server waits for its host yet, so none is resumed'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── who asked ────────────────────────────────────────────────────────────────────

-- Kept as they were said, as `ops_reports.reviewed_by` is: no key to `auth.users`, whose delete would rewrite a record.
alter table public.ops_authority_moves add column if not exists asked_by uuid;
alter table public.ops_intents add column if not exists found_by uuid;

comment on column public.ops_authority_moves.asked_by is
  'Whose move it was: the owner who asked, or the operator who looked. Null for a move of Rust Ops'' own.';
comment on column public.ops_intents.found_by is
  'The operator who looked at the provider and said what became of a command it never answered. Null for its own answer.';

-- ── whose move it is ─────────────────────────────────────────────────────────────

-- Whether a move is a person's: the owner's four, and going on from a step that failed. Going on from a drain is Rust
-- Ops', on the report a person writes (0045).
create or replace function public.ops_is_a_persons(p_from text, p_event text) returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_event in ('request_handover', 'cancel', 'approve_restore', 'resume')
    or (p_event = 'resume_from_review' and p_from <> 'needs_review_draining'), false);
$$;

-- Where a person's move leads from a stage, or null: each of theirs leads from a stage to one place alone.
create or replace function public.ops_leads_to(p_from text, p_event text) returns text
language sql
immutable
set search_path = ''
as $$
  select e.to_stage from public.ops_authority_edges() e
   where e.from_stage = p_from and e.event = p_event and public.ops_is_a_persons(p_from, p_event);
$$;

-- 0042's move, made in the name of `p_by`, or of nobody when it is Rust Ops' own. Only the doors below call it.
create or replace function public.ops_move_by(p_server uuid, p_seen bigint, p_event text, p_to text, p_by uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org         uuid;
  v_stage       text;
  v_revision    bigint;
  v_generation  bigint;
  v_grows       smallint;
  v_held        text;
begin
  -- The allocation row first, as every door of the journal: a move waits for a reservation, a settle, a report or
  -- another move in flight, and is then judged against the revision, the report and the intents it left.
  select a.org_id, a.stage, a.revision, a.generation into v_org, v_stage, v_revision, v_generation
    from public.ops_allocations a
   where a.server_id = p_server
     for no key update;
  if not found then
    return 'unadopted';
  end if;
  if p_seen is distinct from v_revision then
    return 'stale';
  end if;
  select e.grows into v_grows
    from public.ops_authority_edges() e
   where e.from_stage = v_stage and e.event = p_event and e.to_stage = p_to;
  if not found then
    raise exception 'the diagram draws no move from % on % to %', v_stage, p_event, p_to
      using errcode = 'invalid_parameter_value';
  end if;
  if public.ops_is_a_persons(v_stage, p_event) <> (p_by is not null) then
    raise exception 'server %: % is not its caller''s to make', p_server, p_event
      using errcode = 'insufficient_privilege';
  end if;
  v_held := coalesce(
    public.ops_authority_unreported(p_server, v_revision, v_stage, p_to),
    public.ops_authority_held(p_server, p_to));
  if v_held is not null then
    return v_held;
  end if;
  update public.ops_allocations a
     set stage = p_to, generation = a.generation + v_grows, revision = a.revision + 1
   where a.server_id = p_server;
  insert into public.ops_authority_moves (server_id, org_id, revision, event, from_stage, to_stage, generation, asked_by)
  values (p_server, v_org, v_revision + 1, p_event, v_stage, p_to, v_generation + v_grows, p_by);
  return 'moved';
end
$$;

-- Rust Ops' door, which makes its own moves alone.
create or replace function public.ops_move(p_server uuid, p_seen bigint, p_event text, p_to text)
returns text
language sql
security definer
set search_path = ''
as $$
  select public.ops_move_by(p_server, p_seen, p_event, p_to, null);
$$;

-- ── the owner's door ─────────────────────────────────────────────────────────────

-- Whether the session that calls was signed in to, by a person, within ten minutes. Supabase Auth writes when each way
-- of signing in was last used on the session (`amr`), and a session kept alive renews none of them; a way not named
-- here (a renewal, a visitor without an account, one Auth adds later) counts for nothing.
create or replace function public.ops_signed_in_lately() returns boolean
language sql
stable
set search_path = ''
as $$
  select exists (
    select 1
      from jsonb_array_elements(
             case when jsonb_typeof(auth.jwt() -> 'amr') = 'array' then auth.jwt() -> 'amr' else '[]'::jsonb end) used
     where used ->> 'method' in ('password', 'oauth', 'otp', 'magiclink', 'recovery', 'passkey', 'sso/saml', 'totp',
                                 'mfa/phone', 'mfa/webauthn', 'mfa/recovery_code')
       and case when jsonb_typeof(used -> 'timestamp') = 'number'
             then (used ->> 'timestamp')::numeric >= extract(epoch from clock_timestamp()) - 600
             else false end);
$$;

-- The owner's ask, from the revision they were shown: `moved`; `stale` (the server moved since, so they read again);
-- `sign_in` (it begins something, and they signed in too long ago; calling something off asks for no more than being
-- the owner); `unsettled` or `sent` (a return whose reinstall may have begun is not called off); or `unadopted`, which a
-- stranger and a member who is no owner hear of any server alike. An ask the server's stage has no arrow for is a
-- mistaken caller's, refused by name.
create or replace function public.ops_ask(p_server uuid, p_seen bigint, p_ask text) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_me     uuid := auth.uid();
  v_stage  text;
begin
  if v_me is null then
    raise exception 'only a person who is signed in asks' using errcode = 'insufficient_privilege';
  end if;
  if p_ask is null or p_ask not in ('request_handover', 'cancel', 'approve_restore', 'resume') then
    raise exception 'an owner asks nothing named %', coalesce(p_ask, 'null') using errcode = 'invalid_parameter_value';
  end if;
  -- The allocation row first, as every door of the journal: the stage read here is the one the move is made from.
  select a.stage into v_stage
    from public.ops_allocations a
    join public.memberships m on m.org_id = a.org_id and m.user_id = v_me and m.role = 'owner'
   where a.server_id = p_server
     for no key update of a;
  if not found then
    return 'unadopted';
  end if;
  if p_ask <> 'cancel' and not public.ops_signed_in_lately() then
    return 'sign_in';
  end if;
  return public.ops_move_by(p_server, p_seen, p_ask, public.ops_leads_to(v_stage, p_ask), v_me);
end
$$;

-- ── the operator's doors ─────────────────────────────────────────────────────────

-- A step that failed goes on from where it stopped, once `p_by` looked at it: `moved`, `stale` or `unadopted`. A token
-- nobody spent under the server's present generation is good for a day from now, so that the host a person found has the
-- time to bring it. The server alone calls it, for a platform administrator.
create or replace function public.ops_resume(p_server uuid, p_org uuid, p_seen bigint, p_by uuid) returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_stage    text;
  v_verdict  text;
begin
  if p_by is null then
    raise exception 'going on names who looked' using errcode = 'invalid_parameter_value';
  end if;
  select a.stage into v_stage
    from public.ops_allocations a
   where a.server_id = p_server and a.org_id = p_org
     for no key update;
  if not found then
    return 'unadopted';
  end if;
  v_verdict := public.ops_move_by(
    p_server, p_seen, 'resume_from_review', public.ops_leads_to(v_stage, 'resume_from_review'), p_by);
  if v_verdict = 'moved' then
    update public.ops_agents g set expires_at = clock_timestamp() + interval '1 day'
      from public.ops_allocations a
     where g.server_id = p_server and g.ended_at is null and g.enrolled_at is null
       and a.server_id = g.server_id and a.generation = g.generation;
  end if;
  return v_verdict;
end
$$;

-- What became of a server's reinstall that its provider never answered for, as `p_by` found it there: `written`;
-- `settled` (nothing is unknown any more: the provider answered meanwhile, or someone said so first); `stale` or
-- `unadopted`. Taken, the rebuild begins; not taken, the reinstall its owner approved is sent again. Whoever holds the
-- intent loses it, as to any other settle. No word says that it did not run once the system it installed was heard, by
-- the token nothing else was given and though that token's day is over since: a second reinstall would wipe that host.
create or replace function public.ops_reinstall_found(p_server uuid, p_org uuid, p_seen bigint, p_by uuid, p_taken boolean)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_revision    bigint;
  v_generation  bigint;
begin
  if p_by is null or p_taken is null then
    raise exception 'a word on a reinstall names who looked and what they found' using errcode = 'invalid_parameter_value';
  end if;
  select a.revision, a.generation into v_revision, v_generation
    from public.ops_allocations a
   where a.server_id = p_server and a.org_id = p_org
     for no key update;
  if not found then
    return 'unadopted';
  end if;
  if p_seen is distinct from v_revision then
    return 'stale';
  end if;
  update public.ops_intents i
     set outcome = case when p_taken then 'accepted' else 'refused' end, settled_at = clock_timestamp(), found_by = p_by
   where i.server_id = p_server and i.generation = v_generation and i.kind = 'reinstall' and i.outcome = 'unknown'
     and (p_taken or not exists (
           select 1 from public.ops_agents g
            where g.server_id = p_server and g.generation = v_generation and g.ended_at is null and g.heard_at is not null));
  return case when found then 'written' else 'settled' end;
end
$$;

-- ── a host that comes late ───────────────────────────────────────────────────────

-- A person's word gives a token a day more, so its life may pass the day it was opened for.
alter table public.ops_agents drop constraint if exists ops_agents_life;
alter table public.ops_agents add constraint ops_agents_life check (expires_at > opened_at);

-- 0050's door, with one answer changed: a token past its day is `later` while the server still waits for the host it
-- was given to, and `expired` once it does not. Nothing is remembered of such a host: only a token in its day is heard.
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
  v_awaited     boolean;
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
  v_awaited := v_row.generation = v_generation
    and v_stage in ('restore_approved', 'rebuilding', 'verifying', 'needs_review_rebuilding', 'needs_review_verifying');
  v_refused := case
    when v_row.ended_at is not null then 'ended'
    when v_row.public_key is not null then 'spent'
    when v_row.expires_at <= clock_timestamp() and not v_awaited then 'expired'
    when exists (select 1 from public.ops_agents g where g.public_key = p_key) then 'reused'
    when v_row.expires_at <= clock_timestamp() then 'later'
    when v_stage not in ('managed', 'verifying', 'ready_paused') then 'later'
  end;
  if v_refused = 'later' and v_row.expires_at > clock_timestamp() then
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

-- 0047's sweep, which now leaves a server on its way back alone: Rust Ops sends one whose host was not seen to a person
-- (0050), and ending its token here would leave their word nothing to give a day to.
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
       and a.stage in ('managed', 'ready_paused')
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

-- `create or replace` keeps the grants of 0042 and 0047; they are said again so this file reads whole. `ops_ask` is
-- granted to nobody (see the head of this file).
revoke execute on function
  public.ops_is_a_persons(text, text),
  public.ops_leads_to(text, text),
  public.ops_move_by(uuid, bigint, text, text, uuid),
  public.ops_move(uuid, bigint, text, text),
  public.ops_signed_in_lately(),
  public.ops_ask(uuid, bigint, text),
  public.ops_resume(uuid, uuid, bigint, uuid),
  public.ops_reinstall_found(uuid, uuid, bigint, uuid, boolean),
  public.ops_agent_enroll(uuid, text, text),
  public.ops_agents_unclaimed()
from public, anon, authenticated, service_role, uwu_ops;
grant execute on function public.ops_move(uuid, bigint, text, text) to uwu_ops;
grant execute on function
  public.ops_resume(uuid, uuid, bigint, uuid),
  public.ops_reinstall_found(uuid, uuid, bigint, uuid, boolean),
  public.ops_agent_enroll(uuid, text, text),
  public.ops_agents_unclaimed()
to service_role;

commit;
