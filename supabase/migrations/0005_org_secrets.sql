-- ============================================================================
-- Encrypted secrets vault (org-bound). ONE source of truth for API keys, OAuth
-- client secrets and platform tokens (Constitution §8, §A1, §A2).
--
-- SECURITY MODEL (high assurance, defense-in-depth):
--   1. Every value is AES-256-GCM encrypted at the app layer BEFORE it is written
--      (format v1.<iv>.<tag>.<data>). Plaintext never reaches Postgres.
--   2. This table is SERVICE-ROLE ONLY. RLS is enabled with NO policies and NO
--      privileges are granted to `anon`/`authenticated`/`public`. A leaked user
--      JWT therefore cannot read or write the vault via PostgREST — only
--      server-side code holding the service-role key can, and even a full DB
--      dump is useless without TOKEN_ENCRYPTION_KEY (which lives only in env).
--
-- Bootstrap keys that are needed to *reach* this vault (SUPABASE_SERVICE_ROLE_KEY,
-- TOKEN_ENCRYPTION_KEY, SUPABASE_URL/ANON) intentionally stay in env — they are
-- the keys to the vault and cannot live inside it.
-- ============================================================================

create table if not exists public.org_secrets (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  key              text not null,               -- logical name, e.g. 'gemini_api_key'
  value_ciphertext text not null,               -- AES-256-GCM (app layer) — never plaintext
  meta             jsonb not null default '{}'::jsonb, -- NON-secret metadata (label, client_id, scopes, last_rotated)
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (org_id, key)
);

create index if not exists idx_org_secrets_org on public.org_secrets (org_id);

drop trigger if exists trg_set_updated_at on public.org_secrets;
create trigger trg_set_updated_at
  before update on public.org_secrets
  for each row execute function public.set_updated_at();

-- Lock it down: enable RLS, add no policies, and strip every client-facing grant.
alter table public.org_secrets enable row level security;
revoke all on public.org_secrets from public;
revoke all on public.org_secrets from anon;
revoke all on public.org_secrets from authenticated;
-- (service_role bypasses RLS and keeps its default privileges — it is the only
--  identity allowed to touch this table, exclusively from trusted server code.)
