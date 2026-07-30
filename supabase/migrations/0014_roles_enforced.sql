-- ════════════════════════════════════════════════════════════════════════════
--  0014 — roles stop being decoration, and 0013's duplicate keys are removed
-- ════════════════════════════════════════════════════════════════════════════
--
-- TWO JOBS, BOTH CONSEQUENCES OF 0013.
--
-- ── 1. the duplicate foreign keys (a bug in 0013, and it took production down)
--
--   `memberships.org_id` and `invitations.org_id` each declared their own
--   `references public.organizations (id)` inline. Then 0013's §6 loop — which
--   adds `<table>_org_fk` to every table carrying an `org_id` column — added a
--   SECOND key to both, because it excluded only `organizations` itself.
--
--   Two foreign keys between the same pair of tables is valid SQL and completely
--   ambiguous to PostgREST's relationship detector. Every embedded select
--   between them failed with `PGRST201`, which meant `listMemberships` threw on
--   every request and the whole dashboard returned a 500. The application no
--   longer uses an embed there — three plain queries cannot be broken by a
--   constraint somebody adds later — but the duplicates are still wrong and are
--   dropped here.
--
-- ── 2. roles become real
--
--   0013 shipped four roles and said out loud that it did not enforce them:
--   `0002_rls.sql:67-70` grants `authenticated` full SELECT/INSERT/UPDATE/DELETE
--   on every table, and the policies keyed on membership alone, so `viewer`
--   could write exactly as much as `owner`. This closes that.
--
--   **The grants are deliberately NOT revoked.** A blanket
--   `revoke … from authenticated` would break every Server Action that writes
--   through the user's own client — which is most of them — and grants are
--   all-or-nothing per table anyway. Policies are the layer that can express
--   "this role may read but not write", so that is where the rule goes. Grants
--   say *which tables you may attempt*; policies say *which rows, and how*.
--
-- IDEMPOTENT. Safe to run twice.
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- ── 1 ─ drop the duplicate org keys ─────────────────────────────────────────
--
-- The inline `*_org_id_fkey` keys are kept: they carry `on delete cascade`,
-- which is right for a join row (deleting an org should take its memberships and
-- invitations with it). The generated `*_org_fk` keys carry `on delete restrict`,
-- which is right for DATA tables — losing a clip because an org row went away is
-- not something a cascade should be allowed to do quietly — and wrong here.

do $$
begin
  if exists (select 1 from pg_constraint where conname = 'memberships_org_fk') then
    alter table public.memberships drop constraint memberships_org_fk;
  end if;
  if exists (select 1 from pg_constraint where conname = 'invitations_org_fk') then
    alter table public.invitations drop constraint invitations_org_fk;
  end if;
end $$;

-- ── 2 ─ what a role may do, answered in the database ────────────────────────
--
-- These mirror the `GRANTS` table in `app/src/lib/org/types.ts`. Two copies of a
-- rule is normally a smell; here it is the point. The UI copy decides what to
-- SHOW, and it has to run in the browser. The database copy decides what to
-- ALLOW, and it must not be reachable from the browser at all. What matters is
-- that they agree, and they are both short enough to check by eye:
--
--     owner   read + write + administer
--     admin   read + write
--     member  read + write   (content only; org administration is app-level)
--     viewer  read
--
-- SECURITY DEFINER so the lookup itself is not subject to the policies it is
-- being used to evaluate — without it, a policy on `memberships` that calls a
-- function that reads `memberships` recurses.

create or replace function public.org_role(target uuid)
returns text
language sql
stable
security definer
set search_path = public
as $$
  select m.role from public.memberships m
  where m.org_id = target and m.user_id = auth.uid()
  limit 1;
$$;

create or replace function public.can_write_org(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.org_role(target) in ('owner', 'admin', 'member');
$$;

create or replace function public.can_administer_org(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select public.org_role(target) in ('owner', 'admin');
$$;

grant execute on function public.org_role(uuid) to authenticated;
grant execute on function public.can_write_org(uuid) to authenticated;
grant execute on function public.can_administer_org(uuid) to authenticated;

-- ── 3 ─ split every org policy into read and write ──────────────────────────
--
-- 0013 stamped one `for all using (is_org_member(org_id))` policy per table.
-- `for all` cannot distinguish a read from a write, so it could never express a
-- read-only role. Four policies per table can.

do $$
declare
  t text;
begin
  foreach t in array array[
    'content_profile', 'settings', 'ideas', 'tools', 'cost_scenarios',
    'sources', 'source_videos', 'clips', 'platform_accounts', 'posts',
    'metrics', 'reports', 'jobs', 'agent_chats', 'agent_actions',
    'n8n_connections', 'goals', 'plans', 'usage_lines'
  ]
  loop
    if to_regclass(format('public.%I', t)) is null then
      continue;
    end if;

    execute format('alter table public.%I enable row level security', t);

    -- the single `for all` policy from 0013 is replaced, not layered on:
    -- Postgres ORs permissive policies together, so leaving it would grant
    -- writes back to every member and silently undo this whole migration.
    execute format('drop policy if exists %I on public.%I', t || '_org', t);
    execute format('drop policy if exists %I on public.%I', t || '_read', t);
    execute format('drop policy if exists %I on public.%I', t || '_insert', t);
    execute format('drop policy if exists %I on public.%I', t || '_update', t);
    execute format('drop policy if exists %I on public.%I', t || '_delete', t);

    execute format(
      'create policy %I on public.%I for select using (public.is_org_member(org_id))',
      t || '_read', t
    );
    execute format(
      'create policy %I on public.%I for insert with check (public.can_write_org(org_id))',
      t || '_insert', t
    );
    execute format(
      'create policy %I on public.%I for update using (public.can_write_org(org_id)) with check (public.can_write_org(org_id))',
      t || '_update', t
    );
    execute format(
      'create policy %I on public.%I for delete using (public.can_write_org(org_id))',
      t || '_delete', t
    );
  end loop;
end $$;

-- ── 4 ─ the tenancy tables themselves are administered, not merely written ──

drop policy if exists organizations_member on public.organizations;
drop policy if exists organizations_read on public.organizations;
drop policy if exists organizations_write on public.organizations;

create policy organizations_read on public.organizations
  for select using (public.is_org_member(id));
create policy organizations_write on public.organizations
  for update using (public.can_administer_org(id)) with check (public.can_administer_org(id));
-- creating an org is done through `provision_org()` (SECURITY DEFINER), and
-- deleting one is a bespoke ordered operation across 23 tables plus the R2
-- objects the clip rows point at — neither belongs to a blanket policy.

drop policy if exists memberships_visible on public.memberships;
drop policy if exists memberships_read on public.memberships;
drop policy if exists memberships_write on public.memberships;

create policy memberships_read on public.memberships
  for select using (public.is_org_member(org_id));
create policy memberships_insert on public.memberships
  for insert with check (public.can_administer_org(org_id));
create policy memberships_update on public.memberships
  for update using (public.can_administer_org(org_id)) with check (public.can_administer_org(org_id));
-- a member may always remove THEMSELVES; only an administrator may remove others
create policy memberships_delete on public.memberships
  for delete using (public.can_administer_org(org_id) or user_id = auth.uid());

drop policy if exists invitations_visible on public.invitations;

create policy invitations_read on public.invitations
  for select using (
    public.is_org_member(org_id)
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
create policy invitations_insert on public.invitations
  for insert with check (public.can_administer_org(org_id));
create policy invitations_update on public.invitations
  for update using (public.can_administer_org(org_id)) with check (public.can_administer_org(org_id));
create policy invitations_delete on public.invitations
  for delete using (public.can_administer_org(org_id));

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY:
--
--    -- exactly one org key per tenancy table
--    select conname from pg_constraint
--     where conrelid in ('public.memberships'::regclass, 'public.invitations'::regclass)
--       and contype = 'f' order by 1;
--
--    -- four policies per data table, not one
--    select tablename, count(*) from pg_policies
--     where schemaname = 'public' group by 1 order by 1;
--
--    -- the role helpers answer
--    select public.org_role('00000000-0000-0000-0000-000000000001');
--
--  WHAT IS STILL TRUE AFTER THIS FILE:
--    The dashboard's READ path runs on the service-role client
--    (`lib/studio/load.ts`), which bypasses RLS by design. Its isolation is the
--    membership gate in `lib/org/active.ts` — the policies above protect every
--    OTHER path, including anything a browser could attempt with the anon key.
--    Both layers are needed; neither replaces the other.
-- ════════════════════════════════════════════════════════════════════════════
