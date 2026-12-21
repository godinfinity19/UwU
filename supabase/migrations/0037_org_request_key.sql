-- ============================================================================
-- 0037: a new organization is made once for each request that asks for it (ADR-194, W-246).
--
-- The create dialog asks the server for an organization, and the server asks `provision_org`. When the organization
-- was made and its answer was lost on the way back, the person was told it was not saved and pressed again: a name
-- with no Latin letter took a new random address and made a second organization, and any other name was told its
-- address was taken, by the organization the first press had made.
--
-- So a request now carries a key (an Idempotency Key), made by the dialog and kept while its fields are unchanged,
-- and an organization keeps the key of the request that made it. The key is the person's own: the index is on
-- (creator, key), so no person is ever answered with an organization somebody else made. Asked again under a key it
-- has seen, `provision_org` answers with that organization and makes nothing; asked under that key for another name,
-- it refuses (`invalid_parameter_value`), since a changed request is another request; asked without a key, it
-- refuses (`null_value_not_allowed`), since an organization made without one is one nothing can find again.
--
-- Who holds it: the server alone, as `provision_org` since 0017 (SEC-39). The key is visible to the organization's
-- members, as its creator is, and answers only its creator.
--
-- Expand only: the three-argument `provision_org` stays for the code deployed before this one, which calls it when
-- the database has no keyed door yet; it goes, with that fallback, once production runs the keyed code (W-248).
-- Undo:
--   drop function public.provision_org(text, text, uuid, uuid);
--   drop index public.organizations_request_once; alter table public.organizations drop column request_key;
-- ============================================================================

begin;

alter table public.organizations add column if not exists request_key uuid;

comment on column public.organizations.request_key is
  'The key of the request that made the organization, so that request asked again answers with it (0037).';

create unique index if not exists organizations_request_once
  on public.organizations (created_by, request_key)
  where request_key is not null;

create or replace function public.provision_org(p_name text, p_slug text, p_owner uuid, p_request_key uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_name text;
begin
  if p_owner is null or p_request_key is null then
    raise exception 'an organization is made for a person, under the key of the request that asked for it'
      using errcode = 'null_value_not_allowed';
  end if;

  -- The row is the claim: of two presses under one key, the second waits for the first and inserts nothing.
  insert into public.organizations (name, slug, created_by, request_key)
  values (p_name, p_slug, p_owner, p_request_key)
  on conflict (created_by, request_key) where request_key is not null do nothing
  returning id into v_id;

  if v_id is null then
    select o.id, o.name into v_id, v_name
      from public.organizations o
     where o.created_by = p_owner and o.request_key = p_request_key;
    if v_name is distinct from p_name then
      raise exception 'this request key asked for another organization' using errcode = 'invalid_parameter_value';
    end if;
    return v_id;
  end if;

  insert into public.memberships (org_id, user_id, role) values (v_id, p_owner, 'owner');
  insert into public.settings (org_id) values (v_id) on conflict (org_id) do nothing;
  insert into public.content_profile (org_id) values (v_id) on conflict (org_id) do nothing;

  return v_id;
end $$;

revoke execute on function public.provision_org(text, text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.provision_org(text, text, uuid, uuid) to service_role;

commit;
