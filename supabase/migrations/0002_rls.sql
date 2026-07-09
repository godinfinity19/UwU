-- ============================================================================
-- Row Level Security: every row is visible only to its org.
-- Single-tenant v1 assigns every new user to the demo org, but the model is
-- multi-tenant-ready from day 1 (Constitution §8 / master prompt §2).
-- ============================================================================

-- Resolve the caller's org_id from their profile. SECURITY DEFINER so it does
-- not recurse through profiles' own RLS policy.
create or replace function public.auth_org_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select org_id from public.profiles where user_id = auth.uid();
$$;

grant execute on function public.auth_org_id() to authenticated;

-- Enable RLS on all app tables.
do $$
declare
  t text;
  tables text[] := array[
    'profiles', 'content_profile', 'settings', 'ideas', 'idea_platforms',
    'tools', 'cost_scenarios', 'sources', 'source_videos', 'clips',
    'platform_accounts', 'posts', 'metrics', 'reports', 'jobs',
    'agent_chats', 'agent_actions'
  ];
begin
  foreach t in array tables loop
    execute format('alter table public.%I enable row level security;', t);
  end loop;
end;
$$;

-- profiles: a user sees/edits only their own profile row.
drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles
  for all
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

-- Org-scoped tables: one "for all" policy keyed on org_id.
do $$
declare
  t text;
  tables text[] := array[
    'content_profile', 'settings', 'ideas', 'idea_platforms',
    'tools', 'cost_scenarios', 'sources', 'source_videos', 'clips',
    'platform_accounts', 'posts', 'metrics', 'reports', 'jobs',
    'agent_chats', 'agent_actions'
  ];
begin
  foreach t in array tables loop
    execute format('drop policy if exists %I_org on public.%I;', t, t);
    execute format(
      'create policy %I_org on public.%I for all using (org_id = public.auth_org_id()) with check (org_id = public.auth_org_id());',
      t, t
    );
  end loop;
end;
$$;

-- Table privileges for the authenticated role (RLS still filters rows).
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;

-- ---- Auto-provision a profile on signup (single-tenant v1) ------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (org_id, user_id, email, display_name, role)
  values (
    '00000000-0000-0000-0000-000000000001',  -- demo org (v1 single tenant)
    new.id,
    new.email,
    coalesce(split_part(new.email, '@', 1), 'owner'),
    'owner'
  )
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
