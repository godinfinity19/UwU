-- ============================================================================
-- 0048: a server that comes back is reinstalled by one command, reserved once in its generation (ADR-209, W-220).
--
-- The plan takes a server back only clean (`NewVisionRust/MASTER-PLAN.md` §6): the provider wipes it, and nothing its
-- customer left on it is trusted again. That command cannot be taken back, so the journal holds it tighter than an
-- order or an end:
--   · `ops_reserve` gives a `reinstall` only for a server at `restore_approved`, the stage its owner's approved return
--     leads to, and answers `held` at any other. It gives one to be taken in a generation, where an order and an end
--     stay once in the server's life: the server may be handed over and come back again, under another generation;
--   · `ops_dispatch_once` reads that stage again under the same lock, before the product calls the provider;
--   · a return is cancelled only while nothing was sent: `ops_move` answers `unsettled` for the way back to the customer
--     while a reinstall is reserved or unknown, and `sent` once the provider took one, since what the customer would
--     get back is gone;
--   · a rebuild begins only once the provider took a reinstall under this generation: `unsent` before it.
-- The row's trigger holds a hand to the same, as it does for the seal (0041).
--
-- It also gives the journal its index by stage (W-258): two lists are read by it every minute.
--
-- Expand only: a word more in one check, three indexes, four bodies replaced, and one unique index split in two (the
-- new pair holds an order and an end to what the old one did before it goes).
-- Undo, once no intent is a `reinstall`:
--   `ops_reserve` back to 0033's body, `ops_dispatch_once` to 0035's, `ops_authority_held` to 0041's and
--   `ops_authority_moves_forward` to 0042's, then
--   create unique index ops_intents_accepted_once on public.ops_intents (server_id, kind) where outcome = 'accepted';
--   drop index public.ops_intents_ordered_once, public.ops_intents_reinstalled_once, public.idx_ops_allocations_stage;
--   alter table public.ops_intents drop constraint ops_intents_kind_check;
--   alter table public.ops_intents add constraint ops_intents_kind_check check (kind in ('create', 'cancel'));
-- ============================================================================

begin;

-- 0033, 0035, 0041 and 0042 write the bodies this file replaces, and would put theirs back if they ran after it.
do $$
begin
  if to_regprocedure('public.ops_agent_open(uuid, bigint, integer)') is null then
    raise exception '0048 runs after 0047: a reinstalled server has no way to let its agent in yet'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── the command ──────────────────────────────────────────────────────────────────

alter table public.ops_intents drop constraint if exists ops_intents_kind_check;
alter table public.ops_intents add constraint ops_intents_kind_check check (kind in ('create', 'cancel', 'reinstall'));

-- One order and one end in the life of a server, one reinstall in a generation of it.
create unique index if not exists ops_intents_ordered_once on public.ops_intents (server_id, kind)
  where outcome = 'accepted' and kind in ('create', 'cancel');
create unique index if not exists ops_intents_reinstalled_once on public.ops_intents (server_id, generation)
  where outcome = 'accepted' and kind = 'reinstall';
drop index if exists public.ops_intents_accepted_once;

create index if not exists idx_ops_allocations_stage on public.ops_allocations (stage, server_id);

-- 0033's door: `held` is new, and `done` is asked of a reinstall within its generation.
create or replace function public.ops_reserve(
  p_server uuid, p_generation bigint, p_kind text, p_attempt integer, p_holder text, p_lease_seconds integer
) returns table (verdict text, intent_id bigint, claim_version bigint)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_current bigint;
  v_stage text;
  v_id bigint;
  v_claim bigint;
begin
  if p_lease_seconds is null or p_lease_seconds not between 1 and 900 then
    raise exception 'a lease is 1 to 900 seconds, not %', p_lease_seconds using errcode = 'invalid_parameter_value';
  end if;
  select a.org_id, a.generation, a.stage into v_org, v_current, v_stage
    from public.ops_allocations a where a.server_id = p_server for no key update;
  if not found then
    return query select 'unadopted'::text, null::bigint, null::bigint;
    return;
  end if;
  if v_current <> p_generation then
    return query select 'stale'::text, null::bigint, null::bigint;
    return;
  end if;
  if p_kind = 'reinstall' and v_stage <> 'restore_approved' then
    return query select 'held'::text, null::bigint, null::bigint;
    return;
  end if;
  if exists (
    select 1 from public.ops_intents i
     where i.server_id = p_server and i.kind = p_kind and i.outcome = 'accepted'
       and (p_kind <> 'reinstall' or i.generation = p_generation)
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

-- 0035's receipt, for the reinstall too.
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
  v_stage text;
begin
  if p_kind is null or p_kind not in ('create', 'cancel', 'reinstall') then
    raise exception 'a command is create, cancel or reinstall, not %', p_kind using errcode = 'invalid_parameter_value';
  end if;
  -- The allocation row first, as every door of the journal: a receipt waits for an advance in flight and then reads
  -- the generation it left, so no order is dispatched under a generation that is being moved on from.
  select a.generation, a.stage into v_current, v_stage
    from public.ops_allocations a where a.server_id = p_server for no key update;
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
  -- The stage is read again for the one command that wipes a server: every move out of it is held while a reinstall is
  -- open, so it can only have been moved by a hand that turned that guard off, and nothing is wiped on its word.
  if v_current <> p_generation or (p_kind = 'reinstall' and v_stage <> 'restore_approved') then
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

-- ── the moves on either side of it ───────────────────────────────────────────────

-- 0041's answer, with the reinstall: why the journal holds a server back from `p_to`, though the diagram draws the move.
--   · `unsettled`: a command reserved for it may still reach its provider, and the server would be sealed, handed to
--     its customer, or, for a reinstall, left with them;
--   · `sent`: its provider took the reinstall, and the server would be left with its customer, wiped;
--   · `unsent`: its provider took no reinstall under this generation, and the server would be set up as if it had.
-- Null when nothing holds it. One answer for the door and the row's trigger.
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

-- 0042's trigger body, with a word of its own for each reason.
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
        else 'while a command reserved for it may still reach its provider'
      end
      using errcode = 'check_violation';
  end if;
  raise exception 'server %: the diagram draws no move from % (revision %, generation %) to % (revision %, generation %)',
    old.server_id, old.stage, old.revision, old.generation, new.stage, new.revision, new.generation
    using errcode = 'check_violation';
end
$$;

-- `create or replace` keeps the grants of 0033, 0035 and 0041; they are said again so this file reads whole.
revoke execute on function
  public.ops_reserve(uuid, bigint, text, integer, text, integer),
  public.ops_dispatch_once(uuid, bigint, text, integer),
  public.ops_authority_held(uuid, text),
  public.ops_authority_moves_forward()
  from public, anon, authenticated, service_role, uwu_ops;
grant execute on function public.ops_reserve(uuid, bigint, text, integer, text, integer) to uwu_ops;
grant execute on function public.ops_dispatch_once(uuid, bigint, text, integer) to service_role;

commit;
