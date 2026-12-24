-- ============================================================================
-- 0053: what an organization has installed, and the grant each install draws on (W-222 (e)).
--
-- Admission (`lib/entitlements/admission.ts`, ADR-185) decides one more install from the installs it read, so two
-- decisions made from the same installs could both take a package's last units. Here an install is a row, and it is
-- written only while the installs are still the ones its decision was made from:
--   · every write of an organization's installs takes that organization's next revision, and the highest is the version
--     of its installs. A key holds a revision once, whatever wrote it;
--   · `product_install` takes the organization's lock, reads the version, and answers `stale` when it is not the one its
--     caller decided from. The caller reads again and decides again;
--   · an install carries an id its caller made for that one press, so a press whose answer was lost is sent again and
--     stays one install;
--   · `product_uninstall` asks for no version: giving units back overspends nothing, whatever else was written
--     meanwhile. It moves the version, so a decision made before it is made again.
-- The tier and the units an install was admitted with are kept as they were, so a new ranking never moves one already
-- installed. A removal marks its row and never deletes it. Whether an install runs is not here: `standings` answers it
-- from the grants and these rows.
--
-- An account's erasure: the rows go with their organization (`on delete cascade`). They say how it used what it was
-- granted, which is its own data. What was sold is in `grant_events`, which already refuses the organization's deletion
-- (0034), and an install needs a grant there, so none is erased while that record holds its organization. Once the owner
-- decides what an erased organization keeps (PRD-61), nothing here has to change.
--
-- Who holds it: the server reads the table and writes it through the two doors alone. No key a page or the anonymous
-- visitor holds reaches either.
--
-- Expand only: nothing calls the doors until the first product is installed under a grant.
-- Undo:
--   drop function public.product_install(uuid, uuid, bigint, text, text, text, integer);
--   drop function public.product_uninstall(uuid, uuid);
--   drop table public.product_installs;
-- ============================================================================

begin;

do $$
begin
  if to_regclass('public.grant_events') is null then
    raise exception '0053 runs after 0034: an install draws on a grant, and none is recorded yet'
      using errcode = 'object_not_in_prerequisite_state';
  end if;
end
$$;

create table if not exists public.product_installs (
  id            uuid primary key,
  org_id        uuid not null references public.organizations (id) on delete cascade,
  product       text not null check (char_length(product) between 1 and 100),
  grant_id      text not null check (char_length(grant_id) between 1 and 200),
  tier          text,
  units         integer not null,
  revision      bigint not null check (revision > 0),
  installed_at  timestamptz not null default clock_timestamp(),
  removed_at    timestamptz,
  constraint product_installs_version unique (org_id, revision),
  -- The tiers of `lib/entitlements/tiers.ts`, which a test holds equal, under the bound a package's units have
  -- (`MOST_UNITS`). A product its grant names has no tier and holds nothing.
  constraint product_installs_holding check (
    case when tier is null then units = 0 else tier in ('basic', 'medium', 'high') and units between 1 and 1000 end)
);

comment on table public.product_installs is
  'What each organization has installed and the grant each install draws on. Written only through product_install and '
  'product_uninstall; a removed one keeps its row.';
comment on column public.product_installs.tier is
  'The tier a package admitted it under, or null for a product its grant names, which holds no units.';
comment on column public.product_installs.revision is
  'The organization''s write that touched this row last. Its highest is the version of the organization''s installs.';

alter table public.product_installs enable row level security;

revoke all on public.product_installs from anon, authenticated, service_role;
grant select on public.product_installs to service_role;

-- Install one product under the grant that admitted it, while the organization's installs are still at the version the
-- decision was made from. It answers `installed`, also to a press asked again; `stale` when the installs moved, and
-- nothing is written; `ungranted` when that organization was never granted `p_grant`; or `taken` when the id names
-- another install, or one since removed.
create or replace function public.product_install(
  p_install uuid, p_org uuid, p_seen bigint, p_product text, p_grant text, p_tier text, p_units integer)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row      public.product_installs%rowtype;
  v_version  bigint;
begin
  -- One write of an organization's installs at a time, and never beside its erasure, which takes the same row.
  perform 1 from public.organizations o where o.id = p_org for no key update;
  select * into v_row from public.product_installs i where i.id = p_install;
  if found then
    return case
      when v_row.org_id = p_org and v_row.product = p_product and v_row.removed_at is null then 'installed'
      else 'taken'
    end;
  end if;
  select coalesce(max(i.revision), 0) into v_version from public.product_installs i where i.org_id = p_org;
  if p_seen is distinct from v_version then
    return 'stale';
  end if;
  if not exists (
    select 1 from public.grant_events e where e.grant_id = p_grant and e.org_id = p_org and e.kind = 'granted'
  ) then
    return 'ungranted';
  end if;
  insert into public.product_installs (id, org_id, product, grant_id, tier, units, revision)
  values (p_install, p_org, p_product, p_grant, p_tier, p_units, v_version + 1);
  return 'installed';
end
$$;

-- Remove an install, which gives its units back. It answers `removed`, also when it already was, or `missing` when that
-- organization has none by this id.
create or replace function public.product_uninstall(p_org uuid, p_install uuid)
returns text
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.organizations o where o.id = p_org for no key update;
  update public.product_installs i
     set removed_at = clock_timestamp(),
         revision = (select max(n.revision) + 1 from public.product_installs n where n.org_id = p_org)
   where i.id = p_install and i.org_id = p_org and i.removed_at is null;
  return case
    when found or exists (select 1 from public.product_installs i where i.id = p_install and i.org_id = p_org) then 'removed'
    else 'missing'
  end;
end
$$;

revoke execute on function
  public.product_install(uuid, uuid, bigint, text, text, text, integer),
  public.product_uninstall(uuid, uuid)
from public, anon, authenticated, service_role;
grant execute on function
  public.product_install(uuid, uuid, bigint, text, text, text, integer),
  public.product_uninstall(uuid, uuid)
to service_role;

commit;
