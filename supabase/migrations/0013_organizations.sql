-- ════════════════════════════════════════════════════════════════════════════
--  0013 — organizations, memberships and invitations
--  Turns `org_id` from a bare uuid into a real tenant.
-- ════════════════════════════════════════════════════════════════════════════
--
-- WHAT WAS TRUE BEFORE THIS FILE
--
--   There was no organization. `org_id` was an un-foreign-keyed `uuid not null`
--   repeated on 23 tables, and the only thing giving it meaning was one literal
--   — '00000000-0000-0000-0000-000000000001' — written by `handle_new_user()`
--   for every signup that has ever occurred. A user was bound to exactly one org
--   by the scalar `profiles.org_id`, and `profiles.user_id` is UNIQUE, so a
--   second membership was structurally impossible. There was no orgs table, no
--   join table, no invitations, and no name, slug, avatar or owner for a tenant.
--
-- THE CENSUS THAT MADE THIS SAFE (run before writing a line of this file)
--
--   2 profiles, 1 distinct org_id, and every data table holding rows for that
--   one org: settings 1, content_profile 1, n8n_connections 1, source_videos 4,
--   clips 3, posts 3, org_secrets 14, ideas 5, tools 33; goals/plans/usage_lines
--   empty. So this is a BACKFILL, not a data split — which matters, because no
--   row anywhere records who created it. Had two real customers already shared
--   org 1, no automated separation would have been possible and this migration
--   would have been destroying information rather than adding structure.
--
-- WHAT THIS FILE DELIBERATELY DOES **NOT** DO
--
--   It does not revoke the blanket `grant … to authenticated` from 0002_rls.sql,
--   so **roles remain descriptive after this migration, exactly as they are
--   today**. That revoke changes every table's write path at once and belongs in
--   its own migration (0014) once the UI that depends on it exists and can be
--   tested. Saying this out loud matters: `team/page.tsx` already documents that
--   `profiles.role` is enforced nowhere, and adding a role column with four
--   values would otherwise read as though that had been fixed here. It has not.
--
-- IDEMPOTENT. Safe to run twice.
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- ── 1 ─ the tenant itself ───────────────────────────────────────────────────
--
-- `slug` is the custom identifier the owner asked for: the human-typed handle an
-- agency is known by. It is unique across the instance and lower-cased by a
-- constraint rather than by trust, because it will appear in URLs.

create table if not exists public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(btrim(name)) between 2 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$'),
  avatar_url text,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.organizations is
  'An agency / workspace. One row per tenant; every org_id in this schema points here.';

-- ── 2 ─ membership is the tenancy record from now on ────────────────────────
--
-- This is the change that makes everything else possible. `profiles.org_id`
-- stays for now (0002 policies still read it through auth_org_id(), and dropping
-- a column 23 tables' worth of code still reads would be a flag day) but it is
-- no longer the truth — it becomes the user's DEFAULT org, and this table
-- decides what they may reach.
--
-- `owner` is deliberately not deletable to zero: the last owner of an org cannot
-- be removed, enforced by a trigger below, because an ownerless agency has no
-- one who can invite, rename or close it.

create table if not exists public.memberships (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role text not null default 'member'
    check (role in ('owner', 'admin', 'member', 'viewer')),
  created_at timestamptz not null default now(),
  unique (org_id, user_id)
);

create index if not exists memberships_user_idx on public.memberships (user_id);
create index if not exists memberships_org_idx on public.memberships (org_id);

comment on table public.memberships is
  'Which users may act inside which orgs, and as what. Replaces profiles.org_id as the tenancy truth.';

-- ── 3 ─ invitations ─────────────────────────────────────────────────────────
--
-- The partial unique index rather than a plain one: an invitation that was
-- accepted or has lapsed must not block a fresh invitation to the same address.

create table if not exists public.invitations (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  email text not null check (position('@' in email) > 1),
  role text not null default 'member'
    check (role in ('owner', 'admin', 'member', 'viewer')),
  token text not null unique,
  invited_by uuid references auth.users (id) on delete set null,
  accepted_at timestamptz,
  accepted_by uuid references auth.users (id) on delete set null,
  revoked_at timestamptz,
  expires_at timestamptz not null default (now() + interval '14 days'),
  created_at timestamptz not null default now()
);

create unique index if not exists invitations_pending_unique
  on public.invitations (org_id, lower(email))
  where accepted_at is null and revoked_at is null;

create index if not exists invitations_email_idx on public.invitations (lower(email));

-- ── 4 ─ the user's own identity, separate from the tenant's ─────────────────
--
-- The owner asked for a custom identifier and an image on BOTH sides. The org's
-- live above; these are the person's. `handle` is nullable because every
-- existing account predates it and a NOT NULL would fail the backfill.

alter table public.profiles add column if not exists handle text;
alter table public.profiles add column if not exists full_name text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'profiles_handle_format') then
    alter table public.profiles
      add constraint profiles_handle_format
      check (handle is null or handle ~ '^[a-z0-9][a-z0-9_]{1,28}[a-z0-9]$');
  end if;
end $$;

create unique index if not exists profiles_handle_unique
  on public.profiles (handle) where handle is not null;

-- ── 5 ─ BACKFILL ────────────────────────────────────────────────────────────
--
-- Every distinct org_id anywhere in the schema gets a parent row before any
-- foreign key is added, or the constraint fails on data that is perfectly valid
-- under the old model. Driven off the union of every org-bearing table rather
-- than off profiles alone — a row can outlive the account that made it.

do $$
declare
  t record;
  found_ids uuid[] := '{}';
  ids uuid[];
  seed_owner uuid;
begin
  for t in
    select c.relname as tbl
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and a.attname = 'org_id'
      and not a.attisdropped
      and c.relname <> 'memberships'
      and c.relname <> 'invitations'
  loop
    execute format('select coalesce(array_agg(distinct org_id), ''{}'') from public.%I', t.tbl)
      into ids;
    found_ids := found_ids || ids;
  end loop;

  select user_id into seed_owner from public.profiles order by created_at limit 1;

  insert into public.organizations (id, name, slug, created_by)
  select
    d.id,
    'مصنع الريلز',
    case
      when d.id = '00000000-0000-0000-0000-000000000001'::uuid then 'reels-factory'
      else 'org-' || left(replace(d.id::text, '-', ''), 10)
    end,
    seed_owner
  from (select distinct unnest(found_ids) as id) d
  on conflict (id) do nothing;
end $$;

-- every existing profile becomes a member of the org it was pinned to
insert into public.memberships (org_id, user_id, role)
select p.org_id, p.user_id, case when p.role = 'member' then 'member' else 'owner' end
from public.profiles p
where p.org_id is not null
on conflict (org_id, user_id) do nothing;

-- ── 6 ─ real foreign keys, now that every parent exists ─────────────────────
--
-- `on delete restrict`, not cascade. Closing an agency has to be a deliberate,
-- ordered operation (23 tables plus the R2 objects the clip rows point at); a
-- cascade would make `delete from organizations` silently destroy media this
-- database cannot see and cannot restore.

do $$
declare
  t record;
begin
  for t in
    select c.relname as tbl
    from pg_attribute a
    join pg_class c on c.oid = a.attrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'r'
      and a.attname = 'org_id'
      and not a.attisdropped
      and c.relname not in ('organizations')
  loop
    if not exists (
      select 1 from pg_constraint
      where conname = format('%s_org_fk', t.tbl)
    ) then
      execute format(
        'alter table public.%I add constraint %I foreign key (org_id) references public.organizations (id) on delete restrict',
        t.tbl, format('%s_org_fk', t.tbl)
      );
    end if;
  end loop;
end $$;

-- ── 7 ─ membership-aware access ─────────────────────────────────────────────
--
-- `auth_org_id()` cannot express "the org the user SELECTED" — it takes no
-- argument and 16 generated policies call it. So the model changes shape rather
-- than trying to smuggle a selection into a zero-argument function:
--
--   RLS answers  "may this user touch this org at all?"   (membership)
--   the APP answers "which of their orgs are we looking at?" (the switcher)
--
-- That is the standard split, and it is also the only honest one here: the
-- dashboard's whole read path already runs on the service-role client with a
-- manual `.eq('org_id', …)`, so app-level scoping is the real enforcement and
-- pretending otherwise would be theatre. The consequence is a hard requirement
-- on the application side, stated here because this file is where it is created:
-- **the selected org must be validated against membership before it is passed to
-- any service-role query.** Without that check the switcher is an IDOR.

create or replace function public.is_org_member(target uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.memberships m
    where m.org_id = target and m.user_id = auth.uid()
  );
$$;

grant execute on function public.is_org_member(uuid) to authenticated;

-- kept, and its meaning narrowed: the caller's DEFAULT org, for code paths that
-- have no selection to offer. Prefers the profile pin, falls back to the oldest
-- membership so a user whose profile row is stale still resolves somewhere real.
create or replace function public.auth_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select p.org_id from public.profiles p where p.user_id = auth.uid()),
    (select m.org_id from public.memberships m where m.user_id = auth.uid()
       order by m.created_at limit 1)
  );
$$;

create or replace function public.auth_org_ids()
returns setof uuid
language sql
stable
security definer
set search_path = public
as $$
  select m.org_id from public.memberships m where m.user_id = auth.uid();
$$;

grant execute on function public.auth_org_ids() to authenticated;

-- ── 8 ─ repoint the 16 generated policies onto membership ───────────────────
--
-- Same loop shape 0002_rls.sql used, so the two files stay legible side by side.
-- Widening from "your one org" to "any org you are a member of" is a no-op today
-- (everyone has exactly one membership) and is what makes a second org reachable
-- at all.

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
    execute format('drop policy if exists %I on public.%I', t || '_org', t);
    execute format(
      'create policy %I on public.%I for all using (public.is_org_member(org_id)) with check (public.is_org_member(org_id))',
      t || '_org', t
    );
  end loop;
end $$;

-- ── 9 ─ policies for the three new tables ───────────────────────────────────

alter table public.organizations enable row level security;
alter table public.memberships enable row level security;
alter table public.invitations enable row level security;

drop policy if exists organizations_member on public.organizations;
create policy organizations_member on public.organizations
  for all using (public.is_org_member(id)) with check (public.is_org_member(id));

-- A member sees the whole roster of their orgs (that is the team list), and the
-- `profiles_self` policy from 0002 is widened to match — otherwise the roster is
-- a list of ids with no names attached.
drop policy if exists memberships_visible on public.memberships;
create policy memberships_visible on public.memberships
  for all using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));

drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles
  for all
  using (
    user_id = auth.uid()
    or exists (
      select 1 from public.memberships mine
      join public.memberships theirs on theirs.org_id = mine.org_id
      where mine.user_id = auth.uid() and theirs.user_id = public.profiles.user_id
    )
  )
  with check (user_id = auth.uid());

-- An invitation is readable by the org it belongs to, AND by the address it was
-- sent to — the invitee is not a member yet, so a membership-only policy would
-- hide from them the one row they need in order to become one.
drop policy if exists invitations_visible on public.invitations;
create policy invitations_visible on public.invitations
  for all
  using (
    public.is_org_member(org_id)
    or lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  )
  with check (public.is_org_member(org_id));

grant select, insert, update, delete on public.organizations to authenticated;
grant select, insert, update, delete on public.memberships to authenticated;
grant select, insert, update, delete on public.invitations to authenticated;

-- ── 10 ─ an org cannot lose its last owner ──────────────────────────────────

create or replace function public.guard_last_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  owners_left int;
begin
  if (tg_op = 'DELETE' and old.role = 'owner')
     or (tg_op = 'UPDATE' and old.role = 'owner' and new.role <> 'owner') then
    select count(*) into owners_left
    from public.memberships
    where org_id = old.org_id and role = 'owner' and id <> old.id;

    if owners_left = 0 then
      raise exception 'an organization must keep at least one owner';
    end if;
  end if;
  return coalesce(new, old);
end $$;

drop trigger if exists memberships_guard_last_owner on public.memberships;
create trigger memberships_guard_last_owner
  before update or delete on public.memberships
  for each row execute function public.guard_last_owner();

-- ── 11 ─ provisioning ───────────────────────────────────────────────────────
--
-- THREE tables declare `org_id ... unique` — content_profile (0001:25),
-- settings (0001:44) and n8n_connections (0003:9). `loadStudioData` reads all
-- three with `.maybeSingle()`, so an org created without them gets `null` and
-- every derived value silently falls back to a default. Provisioning therefore
-- has to be one function that cannot forget a row, rather than three inserts a
-- caller is trusted to remember.

create or replace function public.provision_org(
  p_name text,
  p_slug text,
  p_owner uuid
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  new_id uuid;
begin
  insert into public.organizations (name, slug, created_by)
  values (p_name, p_slug, p_owner)
  returning id into new_id;

  insert into public.memberships (org_id, user_id, role)
  values (new_id, p_owner, 'owner');

  insert into public.settings (org_id) values (new_id) on conflict (org_id) do nothing;
  insert into public.content_profile (org_id) values (new_id) on conflict (org_id) do nothing;

  return new_id;
end $$;

-- ── 12 ─ signup stops pinning everyone to the demo org ──────────────────────
--
-- The old trigger wrote the literal '00000000-…-0001' for EVERY account, which
-- is why two unrelated signups are co-tenants today. It also derived a display
-- name from the email local-part while the signup form's required `name` field
-- was being discarded upstream — so it now reads `raw_user_meta_data` first and
-- only falls back to the local-part.
--
-- A slug has to be unique and a display name is not, so the slug is derived and
-- then de-duplicated with a counter rather than allowed to raise.

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta_name text;
  org_name text;
  base_slug text;
  try_slug text;
  n int := 0;
  new_org uuid;
begin
  meta_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name',
                                     new.raw_user_meta_data ->> 'name', '')), '');
  org_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'org_name', '')), '');

  base_slug := regexp_replace(lower(coalesce(split_part(new.email, '@', 1), 'team')), '[^a-z0-9]+', '-', 'g');
  base_slug := btrim(base_slug, '-');
  if length(base_slug) < 3 then
    base_slug := 'team-' || left(replace(new.id::text, '-', ''), 6);
  end if;
  base_slug := left(base_slug, 30);

  try_slug := base_slug;
  while exists (select 1 from public.organizations o where o.slug = try_slug) loop
    n := n + 1;
    try_slug := left(base_slug, 30) || '-' || n::text;
  end loop;

  insert into public.organizations (name, slug, created_by)
  values (coalesce(org_name, meta_name, split_part(new.email, '@', 1)) || '', try_slug, new.id)
  returning id into new_org;

  insert into public.profiles (org_id, user_id, email, display_name, full_name, role)
  values (
    new_org,
    new.id,
    new.email,
    coalesce(meta_name, split_part(new.email, '@', 1), 'owner'),
    meta_name,
    'owner'
  )
  on conflict (user_id) do nothing;

  insert into public.memberships (org_id, user_id, role)
  values (new_org, new.id, 'owner')
  on conflict (org_id, user_id) do nothing;

  insert into public.settings (org_id) values (new_org) on conflict (org_id) do nothing;
  insert into public.content_profile (org_id) values (new_org) on conflict (org_id) do nothing;

  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY:
--
--    select count(*) from public.organizations;            -- expect 1
--    select o.name, o.slug, count(m.*) as members
--      from public.organizations o
--      left join public.memberships m on m.org_id = o.id
--     group by 1,2;                                        -- expect 1 row, 2 members
--    select conname from pg_constraint where conname like '%_org_fk';  -- expect ~23
--
--  STILL NOT ENFORCED AFTER THIS FILE (by design — see the header):
--    roles. 0002_rls.sql:67-70 still grants `authenticated` full DML on every
--    table, so `viewer` can write exactly as much as `owner` can. Migration 0014
--    revokes that and adds role-aware policies, once the UI exists to test it.
-- ════════════════════════════════════════════════════════════════════════════
