-- ============================================================================
-- 0057: a managed server's row says where the server stands, drawn from the journal.
--
-- `managed_servers` (0016) is what a customer's Servers page reads and what an account's erasure asks, and nothing ever
-- wrote its `status`, `ready_at` or `last_error`: a server walked from its order to its end stayed `requested`. No door
-- is taught to say it, since the next one would forget. The database draws the row each time the journal is written:
--   · `ops_server_picture` reads the journal (the server's stage, its commands, what the product wants of it, what its
--     host said of its releases) and answers the status, the reason and since when it has been ready, or no row when
--     the journal says nothing of the server: a server set up by hand keeps what was written by hand;
--   · `ops_server_draw` writes that on the row, and writes nothing when the row says it already;
--   · a trigger on each of those four tables draws the server it was written for, whoever wrote it;
--   · the row is a picture and never an input: the journal's doors read nothing of it, and a picture that cannot be
--     drawn (a row another transaction holds, a rule of the row's own) is a warning, never an undone move. The picture
--     is worked out from the whole journal each time, so the next word about the server draws what was missed.
-- `last_error` holds a word of our own (`order_refused`, `update_undone`, `update_refused`, `update_failed`,
-- `setup_failed`, `rebuild_failed`, `restore_failed`), never what a provider or a host answered. `hostname` is not
-- drawn: the journal holds no address, and the product's hosting door writes the one the provider gives.
--
-- A server is `retired` once its provider took the cancel, or when it is no longer wanted and no order for it can have
-- reached a provider. One whose customer holds it stays `ready`: its contract is still ours, so it is not gone.
--
-- Expand only: three functions, four triggers, and every server in the journal drawn once. Undone, the rows keep what
-- was drawn.
-- Undo:
--   begin;
--   set local lock_timeout = '5s';
--   drop trigger trg_ops_server_drawn on public.ops_allocations;
--   drop trigger trg_ops_server_drawn on public.ops_intents;
--   drop trigger trg_ops_server_drawn on public.ops_desires;
--   drop trigger trg_ops_server_drawn on public.ops_releases;
--   drop function public.ops_server_drawn(), public.ops_server_draw(uuid), public.ops_server_picture(uuid);
--   commit;
-- ============================================================================

begin;

set local lock_timeout = '5s';

do $$
begin
  if to_regclass('public.ops_releases') is null then
    raise exception '0057 runs after 0053: the journal does not hold yet what a server''s host says of it'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

-- ── what the journal says of one server ──────────────────────────────────────────

create or replace function public.ops_server_picture(p_server uuid)
returns table (status text, last_error text, ready_at timestamptz)
language plpgsql
stable
set search_path = ''
as $$
declare
  v_stage        text;
  v_generation   bigint;
  v_shown        text;
  -- the generation of the last reinstall the provider took: what a host said before it was said of a system now wiped
  v_wiped        bigint;
  v_ordered      boolean;
  v_on_its_way   boolean;
  v_refused      boolean;
  v_ended        text;
  v_healthy_at   timestamptz;
  v_status       text;
  v_why          text;
begin
  select a.stage, a.generation, s.status into v_stage, v_generation, v_shown
    from public.ops_allocations a
    join public.managed_servers s on s.id = a.server_id
   where a.server_id = p_server;
  if not found then
    return;
  end if;

  select coalesce(max(i.generation) filter (where i.kind = 'reinstall' and i.outcome = 'accepted'), 0),
         coalesce(bool_or(i.kind = 'create' and i.outcome = 'accepted'), false),
         coalesce(bool_or(i.kind = 'create' and i.outcome in ('reserved', 'unknown')), false),
         coalesce(bool_or(i.kind = 'create' and i.outcome = 'refused'), false)
    into v_wiped, v_ordered, v_on_its_way, v_refused
    from public.ops_intents i where i.server_id = p_server;

  select min(r.reported_at) into v_healthy_at
    from public.ops_releases r
   where r.server_id = p_server and r.generation >= v_wiped and r.ended = 'healthy';

  if exists (select 1 from public.ops_intents i
              where i.server_id = p_server and i.kind = 'cancel' and i.outcome = 'accepted') then
    v_status := 'retired';
  -- no longer wanted and never there: no order was taken or may have been, and either one was refused or nothing was
  -- ever said of the server
  elsif not v_ordered and not v_on_its_way and (v_refused or v_shown = 'requested') and exists (
          select 1 from public.ops_desires d
           where d.server_id = p_server and d.desired = 'ended') then
    v_status := 'retired';
  elsif v_stage in ('needs_review_customer_setup', 'needs_review_rebuilding', 'needs_review_verifying') then
    v_status := 'error';
    v_why := case v_stage
      when 'needs_review_customer_setup' then 'setup_failed'
      when 'needs_review_rebuilding' then 'rebuild_failed'
      else 'restore_failed'
    end;
  elsif v_stage in ('rebuilding', 'verifying') or (v_stage = 'restore_approved' and v_wiped = v_generation) then
    v_status := 'provisioning';
  elsif v_stage = 'ready_paused' then
    v_status := 'suspended';
  elsif v_stage in ('customer_setup', 'self_managed', 'restore_approved') then
    v_status := 'ready';
  else
    -- The company runs it, or is on the way to handing it over: the newest release its host has spoken of says how it
    -- stands, whatever generation it was issued under, since a generation changes nothing on the host. One the
    -- product put off (`customer_busy`, 0054) never reached its host, so it says nothing.
    select r.ended into v_ended
      from public.ops_releases r
     where r.server_id = p_server and r.generation >= v_wiped and r.ended <> 'customer_busy'
     order by r.sequence desc
     limit 1;
    if v_ended = 'healthy' then
      v_status := 'ready';
    elsif v_ended = 'stuck' then
      v_status := 'error';
      v_why := 'update_failed';
    elsif v_ended is not null then
      -- taken back or not begun: the server runs what it ran before, if it ran anything
      v_status := case when v_healthy_at is null then 'error' else 'ready' end;
      v_why := case v_ended when 'rolled_back' then 'update_undone' else 'update_refused' end;
    elsif v_wiped > 0 then
      -- restored and resumed with no release ever issued for it: it stood on its host alone (0053)
      v_status := 'ready';
    elsif v_ordered then
      v_status := 'provisioning';
    elsif v_on_its_way then
      v_status := 'requested';
    elsif v_refused then
      v_status := 'error';
      v_why := 'order_refused';
    else
      return;
    end if;
  end if;

  return query select v_status, v_why, v_healthy_at;
end
$$;

-- ── the row ──────────────────────────────────────────────────────────────────────

create or replace function public.ops_server_draw(p_server uuid) returns void
language sql
security definer
set search_path = ''
as $$
  update public.managed_servers s
     set status = p.status,
         last_error = p.last_error,
         -- since when it has been ready: nothing while it is being made, and what stood when the journal cannot say
         ready_at = case when p.status in ('requested', 'provisioning') then null else coalesce(p.ready_at, s.ready_at) end
    from public.ops_server_picture(p_server) p
   where s.id = p_server
     and (s.status, s.last_error, s.ready_at) is distinct from (
       p.status,
       p.last_error,
       case when p.status in ('requested', 'provisioning') then null else coalesce(p.ready_at, s.ready_at) end);
$$;

-- The journal's writer never waits long for the row and never fails for it.
create or replace function public.ops_server_drawn() returns trigger
language plpgsql
security definer
set search_path = ''
set lock_timeout = '2s'
as $$
begin
  begin
    perform public.ops_server_draw(new.server_id);
  exception when others then
    raise warning 'server %: its row was not drawn from the journal: % (%)', new.server_id, sqlerrm, sqlstate;
  end;
  return null;
end
$$;

revoke execute on function
  public.ops_server_picture(uuid),
  public.ops_server_draw(uuid),
  public.ops_server_drawn()
from public, anon, authenticated, service_role, uwu_ops;

-- ── drawn at every word of the journal ───────────────────────────────────────────

drop trigger if exists trg_ops_server_drawn on public.ops_allocations;
create trigger trg_ops_server_drawn
  after update of stage, generation on public.ops_allocations
  for each row execute function public.ops_server_drawn();

drop trigger if exists trg_ops_server_drawn on public.ops_intents;
create trigger trg_ops_server_drawn
  after insert or update on public.ops_intents
  for each row execute function public.ops_server_drawn();

drop trigger if exists trg_ops_server_drawn on public.ops_desires;
create trigger trg_ops_server_drawn
  after insert or update on public.ops_desires
  for each row execute function public.ops_server_drawn();

-- a release given or kept says nothing of the server until its host does
drop trigger if exists trg_ops_server_drawn on public.ops_releases;
create trigger trg_ops_server_drawn
  after update of ended on public.ops_releases
  for each row execute function public.ops_server_drawn();

-- ── the servers that were there before ───────────────────────────────────────────

select public.ops_server_draw(a.server_id) from public.ops_allocations a;

commit;
