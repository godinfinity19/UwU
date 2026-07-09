-- ============================================================================
-- Per-org n8n connection: each client connects their OWN n8n server.
-- The shared secret is stored encrypted (AES-256-GCM) at the app layer; only
-- ciphertext lives here (Constitution §8).
-- ============================================================================

create table if not exists public.n8n_connections (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null unique,
  base_url          text,               -- e.g. https://n8n.client.com
  secret_ciphertext text,               -- encrypted shared secret (app layer)
  status            text not null default 'disconnected'
                      check (status in ('disconnected', 'connected', 'error')),
  last_tested_at    timestamptz,
  last_error        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create index if not exists idx_n8n_connections_org on public.n8n_connections (org_id);

drop trigger if exists trg_set_updated_at on public.n8n_connections;
create trigger trg_set_updated_at
  before update on public.n8n_connections
  for each row execute function public.set_updated_at();

alter table public.n8n_connections enable row level security;

drop policy if exists n8n_connections_org on public.n8n_connections;
create policy n8n_connections_org on public.n8n_connections
  for all
  using (org_id = public.auth_org_id())
  with check (org_id = public.auth_org_id());

grant select, insert, update, delete on public.n8n_connections to authenticated;
