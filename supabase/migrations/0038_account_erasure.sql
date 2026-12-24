-- ============================================================================
-- 0038: an account is erased as the data-deletion page promises (PRD-61, W-228).
--
-- The data-deletion page and the privacy policy promise that a person who writes "Delete my account" has the account
-- and all of its data erased within 30 days. The database refused every way to do it. An organization with an owner
-- could not be deleted: its deletion takes its memberships by cascade, and the last-owner guard (0013 §10) counted
-- that as its last owner leaving (W-228). And 21 tables of the first schema refuse an organization's deletion while
-- they hold its rows, as 0013 §6 chose, so that closing an organization is a deliberate, ordered operation.
--
-- This is that operation, as two doors for the server alone:
--   · `erasure_plan(account)`: each organization the account belongs to and its fate. `erase` when the account is its
--     only member; `held` when it is, and the organization keeps records kept for good (rights granted, Rust Ops'
--     journal), until the owner decides what an erased organization keeps (PRD-61); `leave` when another owner stays,
--     or the account owns nothing there; `refuse` while the account is the last owner of an organization others use,
--     until they hand it on. With each goes its name and, for one it erases, how much it still holds outside the
--     database, so the whole plan is one read however many organizations there are. Of one it leaves, the count is of
--     the account's own consents to export from Google (0049), which go with the account.
--   · `erase_account(account, organizations)`: takes the account's organizations' locks and reads the plan again, then
--     acts only when nothing is refused (`object_in_use`) or held (`restrict_violation`), when the plan erases exactly
--     the organizations its caller was shown (`invalid_parameter_value`), and when nothing that reaches outside the
--     database is left in them (`object_not_in_prerequisite_state`): a publishing account, an engine, a server that is
--     not retired, a clip's file in storage, a consent to export from Google, and wherever it was given one the
--     account gave itself (0049's rows leave with the organization or the person, and with them the one token that can
--     end the consent at Google). The product's own disconnects let those go where they live first, so a
--     plan that holds or refuses stops the server before it lets anything go. Then the first schema's rows by name, the
--     organizations (their other rows go by cascade), and the account's memberships of the organizations it leaves.
--   The account itself is the server's next step, through Supabase's API (`auth.admin.deleteUser`), and its profile
--   goes with it: until then the profile is how the server finds the account again by its address.
--
-- Also:
--   · the guard lets an organization's own deletion take its owners, and takes the organization's lock before it counts
--     them, so two owners who leave at once can no longer leave it with none;
--   · a profile forgets an organization that is erased (`on delete set null`). 0001 pinned each profile to one
--     organization, and a person who left the organization they signed up into still names it. Nothing reads the pin
--     but `auth_org_id()`, which falls back to the person's oldest membership.
--
-- Who holds it: the server alone (service_role). The guard runs for whoever writes a membership, as before.
-- Undo:
--   drop function public.erase_account(uuid, uuid[]); drop function public.erasure_plan(uuid);
--   run 0013's `guard_last_owner` (§10) again;
--   alter table public.profiles drop constraint profiles_org_fk, add constraint profiles_org_fk foreign key (org_id)
--     references public.organizations (id) on delete restrict;
--   and, once every profile names an organization again: alter table public.profiles alter column org_id set not null;
-- ============================================================================

begin;

-- ── 1 ─ the last owner goes with the organization, and owners leave one at a time ───────────────────────────────────

create or replace function public.guard_last_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owners_left int;
begin
  if (tg_op = 'DELETE' and old.role = 'owner')
     or (tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner') then
    -- Two owners who left at once each counted the other as staying, so one leaves at a time. An organization's own
    -- deletion takes its memberships after its row is gone, and then there is no owner left to keep.
    perform 1 from public.organizations o where o.id = old.org_id for no key update;
    if not found then
      return coalesce(new, old);
    end if;
    select count(*) into owners_left
      from public.memberships m
     where m.org_id = old.org_id and m.role = 'owner' and m.id <> old.id;
    if owners_left = 0 then
      raise exception 'an organization must keep at least one owner';
    end if;
  end if;
  return coalesce(new, old);
end $$;

-- ── 2 ─ a profile forgets an organization that is erased ─────────────────────────────────────────────────────────

alter table public.profiles alter column org_id drop not null;
alter table public.profiles
  drop constraint if exists profiles_org_fk,
  add constraint profiles_org_fk foreign key (org_id) references public.organizations (id) on delete set null;

-- ── 3 ─ the plan ─────────────────────────────────────────────────────────────────────────────────────────────────

-- The earlier drafts of this file answered without the names and the counts, and without the consents to export, and
-- what a function returns is changed only by making it again.
drop function if exists public.erasure_plan(uuid);
create function public.erasure_plan(p_account uuid)
returns table (org_id uuid, name text, fate text, publishing int, engines int, clip_files int, servers int, export_grants int)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kept text;
  v_found uuid[];
  v_held uuid[] := '{}';
  -- by organization, the consents to export kept in it, and how many of them the account gave
  v_grants jsonb := '{}';
begin
  if p_account is null then
    raise exception 'an erasure is planned for an account' using errcode = 'null_value_not_allowed';
  end if;
  -- Records kept for good refuse their organization's deletion (0033, 0034, 0035), and each is read only where its
  -- migration has been applied, so this one needs none of them.
  foreach v_kept in array array['grant_events', 'ops_allocations', 'ops_dispatches'] loop
    if to_regclass('public.' || v_kept) is not null then
      execute format(
        'select coalesce(array_agg(distinct k.org_id), ''{}'') from public.%I k
          where k.org_id in (select m.org_id from public.memberships m where m.user_id = $1)', v_kept)
        into v_found using p_account;
      v_held := v_held || v_found;
    end if;
  end loop;
  if to_regclass('public.portability_grants') is not null then
    execute
      'select coalesce(jsonb_object_agg(k.org_id, jsonb_build_object(''all'', k.n, ''own'', k.own)), ''{}'')
         from (select g.org_id, count(*)::int as n, (count(*) filter (where g.granted_by = $1))::int as own
                 from public.portability_grants g
                where g.org_id in (select m.org_id from public.memberships m where m.user_id = $1)
                group by g.org_id) k'
      into v_grants using p_account;
  end if;
  -- The first four counts are null for an organization it does not erase, whose connections are not this account's to
  -- let go; the consents to export are counted in one it leaves too, the account's own alone.
  return query
    select f.id, o.name, f.fate, c.publishing, c.engines, c.clip_files, c.servers,
           case f.fate
             when 'erase' then coalesce((v_grants #>> array[f.id::text, 'all'])::int, 0)
             when 'leave' then coalesce((v_grants #>> array[f.id::text, 'own'])::int, 0)
           end
      from (
        select m.org_id as id,
               case
                 when not exists (select 1 from public.memberships n where n.org_id = m.org_id and n.user_id <> p_account)
                   then case when m.org_id = any (v_held) then 'held' else 'erase' end
                 when m.role <> 'owner'
                   or exists (select 1 from public.memberships n
                               where n.org_id = m.org_id and n.user_id <> p_account and n.role = 'owner')
                   then 'leave'
                 else 'refuse'
               end as fate
          from public.memberships m
         where m.user_id = p_account
      ) f
      join public.organizations o on o.id = f.id
      left join lateral (
        select
          -- an Instagram account goes with its Page, so only what was connected by itself is counted
          (select count(*)::int from public.publishing_accounts a where a.org_id = f.id and a.parent_id is null) as publishing,
          (select count(*)::int from public.engine_connections e where e.org_id = f.id) as engines,
          (select (count(k.storage_path) + count(k.thumb_storage_path))::int from public.clips k where k.org_id = f.id) as clip_files,
          (select count(*)::int from public.managed_servers s where s.org_id = f.id and s.status <> 'retired') as servers
      ) c on f.fate = 'erase'
     order by f.id;
end $$;

-- ── 4 ─ the erasure ──────────────────────────────────────────────────────────────────────────────────────────────

create or replace function public.erase_account(p_account uuid, p_erase uuid[])
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_erase uuid[];
  v_leave uuid[];
  v_refuse uuid[];
  v_held uuid[];
  v_asked uuid[];
  v_consented boolean := false;
  v_connected text[];
begin
  if p_account is null or p_erase is null then
    raise exception 'an erasure names an account and the organizations it erases' using errcode = 'null_value_not_allowed';
  end if;

  -- Locked in one order before the plan is read again: a member who joins, and an owner who leaves (the guard takes
  -- the same lock), wait until this is done, so the plan acted on is the plan read.
  perform 1 from public.organizations o
   where o.id in (select m.org_id from public.memberships m where m.user_id = p_account)
   order by o.id
   for update;

  select coalesce(array_agg(p.org_id order by p.org_id) filter (where p.fate = 'erase'), '{}'),
         coalesce(array_agg(p.org_id order by p.org_id) filter (where p.fate = 'leave'), '{}'),
         coalesce(array_agg(p.org_id order by p.org_id) filter (where p.fate = 'refuse'), '{}'),
         coalesce(array_agg(p.org_id order by p.org_id) filter (where p.fate = 'held'), '{}')
    into v_erase, v_leave, v_refuse, v_held
    from public.erasure_plan(p_account) p;

  if cardinality(v_refuse) > 0 then
    raise exception 'the account is the last owner of % organization(s) others use', cardinality(v_refuse)
      using errcode = 'object_in_use';
  end if;
  if cardinality(v_held) > 0 then
    raise exception '% organization(s) of the account alone keep records kept for good', cardinality(v_held)
      using errcode = 'restrict_violation';
  end if;

  select coalesce(array_agg(distinct a order by a), '{}') into v_asked from unnest(p_erase) a;
  if v_asked is distinct from v_erase then
    raise exception 'the organizations to erase are not the ones the plan erases now'
      using errcode = 'invalid_parameter_value';
  end if;

  if to_regclass('public.portability_grants') is not null then
    execute 'select exists (select 1 from public.portability_grants g where g.org_id = any ($1) or g.granted_by = $2)'
      into v_consented using v_erase, p_account;
  end if;
  select array_agg(c.kind) into v_connected
    from (
      select 'publishing accounts' as kind
       where exists (select 1 from public.publishing_accounts a where a.org_id = any (v_erase))
      union all
      select 'engines' where exists (select 1 from public.engine_connections e where e.org_id = any (v_erase))
      union all
      select 'servers'
       where exists (select 1 from public.managed_servers s where s.org_id = any (v_erase) and s.status <> 'retired')
      union all
      select 'clip files'
       where exists (select 1 from public.clips k
                      where k.org_id = any (v_erase) and (k.storage_path is not null or k.thumb_storage_path is not null))
      union all
      select 'consents to export' where v_consented
    ) c;
  if v_connected is not null then
    raise exception 'let these go first: %', array_to_string(v_connected, ', ')
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  -- The first schema's tables refuse an organization's deletion while they hold its rows (0013 §6), so they go by
  -- name. Every key between them deletes or forgets, so their order is free.
  delete from public.settings t where t.org_id = any (v_erase);
  delete from public.content_profile t where t.org_id = any (v_erase);
  delete from public.n8n_connections t where t.org_id = any (v_erase);
  delete from public.org_secrets t where t.org_id = any (v_erase);
  delete from public.ideas t where t.org_id = any (v_erase);
  delete from public.idea_platforms t where t.org_id = any (v_erase);
  delete from public.sources t where t.org_id = any (v_erase);
  delete from public.source_videos t where t.org_id = any (v_erase);
  delete from public.clips t where t.org_id = any (v_erase);
  delete from public.platform_accounts t where t.org_id = any (v_erase);
  delete from public.posts t where t.org_id = any (v_erase);
  delete from public.metrics t where t.org_id = any (v_erase);
  delete from public.jobs t where t.org_id = any (v_erase);
  delete from public.agent_chats t where t.org_id = any (v_erase);
  delete from public.agent_actions t where t.org_id = any (v_erase);
  delete from public.reports t where t.org_id = any (v_erase);
  delete from public.goals t where t.org_id = any (v_erase);
  delete from public.plans t where t.org_id = any (v_erase);
  delete from public.tools t where t.org_id = any (v_erase);
  delete from public.cost_scenarios t where t.org_id = any (v_erase);
  delete from public.usage_lines t where t.org_id = any (v_erase);

  delete from public.organizations o where o.id = any (v_erase);
  delete from public.memberships m where m.user_id = p_account and m.org_id = any (v_leave);

  return jsonb_build_object('erased', to_jsonb(v_erase), 'left', to_jsonb(v_leave));
end $$;

revoke execute on function public.erasure_plan(uuid) from public, anon, authenticated;
revoke execute on function public.erase_account(uuid, uuid[]) from public, anon, authenticated;
grant execute on function public.erasure_plan(uuid) to service_role;
grant execute on function public.erase_account(uuid, uuid[]) to service_role;

commit;
