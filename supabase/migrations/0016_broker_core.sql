-- 0016 — the broker's core tables (ADR-054, ADR-056, ADR-061).
--
-- What a customer's workspace is made of once the product is an automation
-- broker rather than a clip factory:
--
--   engine_connections  an engine instance the customer connected — their own
--                       n8n today; Make, Zapier and Albato through the same row
--                       shape when their adapters land. Replaces the one-row
--                       `n8n_connections` (kept, dormant; its rows are copied).
--   workflow_installs   a template we installed on one connection, pinned to
--                       the template version that was installed.
--   workflow_runs       execution metadata synced from the engine — status,
--                       timing, names. Never payloads: a run's data can carry
--                       the customer's own credentials (ISSUES SEC-25).
--   managed_servers     a server sold through us and owned by the customer,
--                       from request to retirement (ADR-056).
--
-- Isolation: RLS on every table, membership for reads, `can_write_org` for
-- writes, `can_administer_org` for anything that spends money or hands over a
-- credential (connections, servers). The app ALSO filters by org_id on every
-- query — two locks, on purpose.
--
-- Secrets: `*_ciphertext` columns hold AES-256-GCM envelopes written by
-- `app/src/lib/crypto/encryption.ts` (`v2.<keyId>.…`). Nothing here is
-- readable without TOKEN_ENCRYPTION_KEY, and the service-role path is the
-- only one that ever decrypts.

-- ── engine_connections ───────────────────────────────────────────────────────

create table if not exists public.engine_connections (
  id                         uuid primary key default gen_random_uuid(),
  org_id                     uuid not null references public.organizations(id) on delete cascade,
  engine                     text not null check (engine in ('n8n', 'make', 'zapier', 'albato')),
  label                      text not null default '',
  base_url                   text not null,
  api_key_ciphertext         text not null,
  webhook_secret_ciphertext  text,
  status                     text not null default 'untested'
                               check (status in ('untested', 'connected', 'error')),
  last_tested_at             timestamptz,
  last_error                 text,
  workflow_count             integer check (workflow_count is null or workflow_count >= 0),
  created_by                 uuid references auth.users(id) on delete set null,
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now(),
  constraint engine_connections_base_url_http check (base_url ~* '^https?://'),
  constraint engine_connections_label_len check (char_length(label) <= 80),
  constraint engine_connections_unique_target unique (org_id, engine, base_url)
);

create index if not exists idx_engine_connections_org on public.engine_connections (org_id, engine);

drop trigger if exists trg_set_updated_at on public.engine_connections;
create trigger trg_set_updated_at
  before update on public.engine_connections
  for each row execute function public.set_updated_at();

comment on table public.engine_connections is
  'An automation engine instance a workspace connected. API key stored as an AES-256-GCM envelope; decrypted server-side only.';

-- Carry the one-row-per-org n8n connections over, once. `insert … select` with
-- `on conflict do nothing` keeps the copy idempotent if this file is pasted
-- twice. Rows with no URL or no key were never usable and are not copied.
insert into public.engine_connections
  (org_id, engine, label, base_url, api_key_ciphertext, webhook_secret_ciphertext, status, last_tested_at, last_error, created_at, updated_at)
select
  n.org_id, 'n8n', 'n8n', n.base_url, n.api_key_ciphertext, n.secret_ciphertext,
  case n.status when 'connected' then 'connected' when 'error' then 'error' else 'untested' end,
  n.last_tested_at, n.last_error, n.created_at, n.updated_at
from public.n8n_connections n
where n.base_url is not null and n.api_key_ciphertext is not null
on conflict (org_id, engine, base_url) do nothing;

-- ── workflow_installs ────────────────────────────────────────────────────────

create table if not exists public.workflow_installs (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations(id) on delete cascade,
  connection_id       uuid not null references public.engine_connections(id) on delete cascade,
  template_id         text not null,
  template_version    integer not null check (template_version > 0),
  engine_workflow_id  text,
  status              text not null default 'installing'
                        check (status in ('installing', 'active', 'inactive', 'error', 'removed')),
  config              jsonb not null default '{}'::jsonb,
  last_error          text,
  installed_by        uuid references auth.users(id) on delete set null,
  installed_at        timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists idx_workflow_installs_org on public.workflow_installs (org_id, status);
create index if not exists idx_workflow_installs_connection on public.workflow_installs (connection_id);

drop trigger if exists trg_set_updated_at on public.workflow_installs;
create trigger trg_set_updated_at
  before update on public.workflow_installs
  for each row execute function public.set_updated_at();

comment on table public.workflow_installs is
  'A catalogue template installed on one engine connection, pinned to the version that was installed.';

-- ── workflow_runs ────────────────────────────────────────────────────────────

create table if not exists public.workflow_runs (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null references public.organizations(id) on delete cascade,
  connection_id       uuid not null references public.engine_connections(id) on delete cascade,
  install_id          uuid references public.workflow_installs(id) on delete set null,
  engine_run_id       text not null,
  engine_workflow_id  text not null,
  workflow_name       text,
  status              text not null
                        check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  started_at          timestamptz,
  finished_at         timestamptz,
  error               text,
  synced_at           timestamptz not null default now(),
  constraint workflow_runs_error_len check (error is null or char_length(error) <= 400),
  constraint workflow_runs_unique_per_engine unique (connection_id, engine_run_id)
);

create index if not exists idx_workflow_runs_org_started on public.workflow_runs (org_id, started_at desc);
create index if not exists idx_workflow_runs_install on public.workflow_runs (install_id);

comment on table public.workflow_runs is
  'Execution metadata synced from an engine. Status, timing and names only — payloads stay on the engine.';

-- ── managed_servers ──────────────────────────────────────────────────────────

create table if not exists public.managed_servers (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid not null references public.organizations(id) on delete cascade,
  provider       text not null,
  region         text,
  plan           text,
  status         text not null default 'requested'
                   check (status in ('requested', 'provisioning', 'ready', 'error', 'suspended', 'retired')),
  hostname       text,
  connection_id  uuid references public.engine_connections(id) on delete set null,
  requested_by   uuid references auth.users(id) on delete set null,
  requested_at   timestamptz not null default now(),
  ready_at       timestamptz,
  last_error     text,
  updated_at     timestamptz not null default now()
);

create index if not exists idx_managed_servers_org on public.managed_servers (org_id, status);

drop trigger if exists trg_set_updated_at on public.managed_servers;
create trigger trg_set_updated_at
  before update on public.managed_servers
  for each row execute function public.set_updated_at();

comment on table public.managed_servers is
  'A server resold through the broker, owned by the customer, administered by the platform (ADR-056).';

-- ── RLS ──────────────────────────────────────────────────────────────────────

alter table public.engine_connections enable row level security;
alter table public.workflow_installs  enable row level security;
alter table public.workflow_runs      enable row level security;
alter table public.managed_servers    enable row level security;

grant select, insert, update, delete on public.engine_connections to authenticated;
grant select, insert, update, delete on public.workflow_installs  to authenticated;
grant select, insert, update, delete on public.workflow_runs      to authenticated;
grant select, insert, update, delete on public.managed_servers    to authenticated;

-- connections carry a credential and point our server at a host: admin to write
drop policy if exists engine_connections_read   on public.engine_connections;
drop policy if exists engine_connections_insert on public.engine_connections;
drop policy if exists engine_connections_update on public.engine_connections;
drop policy if exists engine_connections_delete on public.engine_connections;
create policy engine_connections_read   on public.engine_connections for select using (public.is_org_member(org_id));
create policy engine_connections_insert on public.engine_connections for insert with check (public.can_administer_org(org_id));
create policy engine_connections_update on public.engine_connections for update using (public.can_administer_org(org_id)) with check (public.can_administer_org(org_id));
create policy engine_connections_delete on public.engine_connections for delete using (public.can_administer_org(org_id));

-- installs change what runs on the customer's engine: writers may install
drop policy if exists workflow_installs_read   on public.workflow_installs;
drop policy if exists workflow_installs_insert on public.workflow_installs;
drop policy if exists workflow_installs_update on public.workflow_installs;
drop policy if exists workflow_installs_delete on public.workflow_installs;
create policy workflow_installs_read   on public.workflow_installs for select using (public.is_org_member(org_id));
create policy workflow_installs_insert on public.workflow_installs for insert with check (public.can_write_org(org_id));
create policy workflow_installs_update on public.workflow_installs for update using (public.can_write_org(org_id)) with check (public.can_write_org(org_id));
create policy workflow_installs_delete on public.workflow_installs for delete using (public.can_administer_org(org_id));

-- runs are a mirror of the engine: writers may sync, nobody edits history by hand
drop policy if exists workflow_runs_read   on public.workflow_runs;
drop policy if exists workflow_runs_insert on public.workflow_runs;
drop policy if exists workflow_runs_update on public.workflow_runs;
drop policy if exists workflow_runs_delete on public.workflow_runs;
create policy workflow_runs_read   on public.workflow_runs for select using (public.is_org_member(org_id));
create policy workflow_runs_insert on public.workflow_runs for insert with check (public.can_write_org(org_id));
create policy workflow_runs_update on public.workflow_runs for update using (public.can_write_org(org_id)) with check (public.can_write_org(org_id));
create policy workflow_runs_delete on public.workflow_runs for delete using (public.can_administer_org(org_id));

-- servers cost money: admin to request, platform (service role) to move status
drop policy if exists managed_servers_read   on public.managed_servers;
drop policy if exists managed_servers_insert on public.managed_servers;
drop policy if exists managed_servers_update on public.managed_servers;
drop policy if exists managed_servers_delete on public.managed_servers;
create policy managed_servers_read   on public.managed_servers for select using (public.is_org_member(org_id));
create policy managed_servers_insert on public.managed_servers for insert with check (public.can_administer_org(org_id));
create policy managed_servers_update on public.managed_servers for update using (public.can_administer_org(org_id)) with check (public.can_administer_org(org_id));
create policy managed_servers_delete on public.managed_servers for delete using (public.can_administer_org(org_id));
