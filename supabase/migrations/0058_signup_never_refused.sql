-- ════════════════════════════════════════════════════════════════════════════
--  0058 — a sign-up is never refused for the workspace made with it.
-- ════════════════════════════════════════════════════════════════════════════
--
-- `handle_new_user` (0013) makes the person's organization inside the insert of the person, so a refused row refused
-- the sign-up for good, as "Database error saving new user". The table refused four ordinary people: an address whose
-- slug is cut at a separator, a name (or a one-letter address with no name) under 2 letters, a name over 80, and two
-- people with the same first part signing up in the same moment.
--
-- Only the function is replaced, so its owner and grants stay as 0026 left them, and an ordinary sign-up gets what it
-- got before. What the table would refuse is now made to fit: the slug is trimmed after it is cut, the name is cut to
-- 80 and, when nothing given has 2 letters, is the slug; a slug taken meanwhile is passed over, and after five such
-- tries a random tail ends the search.
--
-- It may run again, and a lock that is not free within five seconds ends it with nothing applied.
-- Undo:
--   begin;
--   set local lock_timeout = '5s';
--   create or replace function public.handle_new_user()
--   returns trigger
--   language plpgsql
--   security definer
--   set search_path = public
--   as $$
--   declare
--     meta_name text;
--     org_name text;
--     base_slug text;
--     try_slug text;
--     n int := 0;
--     new_org uuid;
--   begin
--     meta_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name',
--                                        new.raw_user_meta_data ->> 'name', '')), '');
--     org_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'org_name', '')), '');
--   
--     base_slug := regexp_replace(lower(coalesce(split_part(new.email, '@', 1), 'team')), '[^a-z0-9]+', '-', 'g');
--     base_slug := btrim(base_slug, '-');
--     if length(base_slug) < 3 then
--       base_slug := 'team-' || left(replace(new.id::text, '-', ''), 6);
--     end if;
--     base_slug := left(base_slug, 30);
--   
--     try_slug := base_slug;
--     while exists (select 1 from public.organizations o where o.slug = try_slug) loop
--       n := n + 1;
--       try_slug := left(base_slug, 30) || '-' || n::text;
--     end loop;
--   
--     insert into public.organizations (name, slug, created_by)
--     values (coalesce(org_name, meta_name, split_part(new.email, '@', 1)) || '', try_slug, new.id)
--     returning id into new_org;
--   
--     insert into public.profiles (org_id, user_id, email, display_name, full_name, role)
--     values (
--       new_org,
--       new.id,
--       new.email,
--       coalesce(meta_name, split_part(new.email, '@', 1), 'owner'),
--       meta_name,
--       'owner'
--     )
--     on conflict (user_id) do nothing;
--   
--     insert into public.memberships (org_id, user_id, role)
--     values (new_org, new.id, 'owner')
--     on conflict (org_id, user_id) do nothing;
--   
--     insert into public.settings (org_id) values (new_org) on conflict (org_id) do nothing;
--     insert into public.content_profile (org_id) values (new_org) on conflict (org_id) do nothing;
--   
--     return new;
--   end $$;
--   commit;

begin;

set local lock_timeout = '5s';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  meta_name text;
  given_org_name text;
  local_part text;
  org_name text;
  base_slug text;
  try_slug text;
  n int := 0;
  new_org uuid;
begin
  meta_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name',
                                     new.raw_user_meta_data ->> 'name', '')), '');
  given_org_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'org_name', '')), '');
  local_part := split_part(new.email, '@', 1);

  base_slug := regexp_replace(lower(coalesce(local_part, 'team')), '[^a-z0-9]+', '-', 'g');
  base_slug := btrim(base_slug, '-');
  if length(base_slug) < 3 then
    base_slug := 'team-' || left(replace(new.id::text, '-', ''), 6);
  end if;
  -- cut, then trimmed: a slug may not end on the separator the cut can leave
  base_slug := btrim(left(base_slug, 30), '-');

  -- the first of these that the table's rule for a name takes, cut to its length
  select btrim(left(given.name, 80)) into org_name
    from unnest(array[given_org_name, meta_name, local_part]) with ordinality as given(name, place)
   where length(btrim(left(given.name, 80))) >= 2
   order by given.place
   limit 1;

  -- the next free number; one taken between the look and the write writes nothing, and the look is made again
  try_slug := base_slug;
  for attempt in 1..5 loop
    while exists (select 1 from public.organizations o where o.slug = try_slug) loop
      n := n + 1;
      try_slug := base_slug || '-' || n::text;
    end loop;
    insert into public.organizations (name, slug, created_by)
    values (coalesce(org_name, try_slug), try_slug, new.id)
    on conflict (slug) do nothing
    returning id into new_org;
    exit when new_org is not null;
  end loop;

  -- many arriving at once under one first part: a random tail, which fits the 40 letters a slug may have
  if new_org is null then
    try_slug := base_slug || '-' || left(replace(gen_random_uuid()::text, '-', ''), 9);
    insert into public.organizations (name, slug, created_by)
    values (coalesce(org_name, try_slug), try_slug, new.id)
    returning id into new_org;
  end if;

  insert into public.profiles (org_id, user_id, email, display_name, full_name, role)
  values (
    new_org,
    new.id,
    new.email,
    coalesce(meta_name, local_part, 'owner'),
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

commit;
