-- ============================================================================
-- Reels Factory — schema (Phase 1 creates the full data spine).
-- Every table: id uuid pk, org_id uuid, created_at, updated_at.
-- Enums are modelled as text + CHECK for easy evolution.
-- ============================================================================

create extension if not exists pgcrypto;

-- ---- profiles: one row per auth user, carries their org_id -----------------
create table if not exists public.profiles (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  user_id      uuid not null unique references auth.users (id) on delete cascade,
  display_name text,
  email        text,
  avatar_url   text,
  role         text not null default 'owner' check (role in ('owner', 'member')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---- content_profile: the "info fields" the AI agent reads as context ------
create table if not exists public.content_profile (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null unique,
  niche               text,
  content_description text,
  main_goal           text,
  target_audience     text,
  budget_monthly      numeric,
  device              text check (device in ('phone', 'computer', 'both')),
  current_plan        text,
  languages           text,
  tone                text,
  posting_frequency   text,
  notes               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

-- ---- settings: automation + AI + guardrails --------------------------------
create table if not exists public.settings (
  id                           uuid primary key default gen_random_uuid(),
  org_id                       uuid not null unique,
  automation_level             text not null default 'manual' check (automation_level in ('manual', 'review', 'auto')),
  daily_post_limit             integer not null default 5,
  default_platforms            jsonb not null default '[]'::jsonb,
  timezone                     text not null default 'Africa/Cairo',
  ai_primary_provider          text not null default 'nim' check (ai_primary_provider in ('nim', 'ollama', 'gemini')),
  ai_fallback_provider         text not null default 'gemini' check (ai_fallback_provider in ('nim', 'ollama', 'gemini')),
  require_publish_confirmation boolean not null default true,
  created_at                   timestamptz not null default now(),
  updated_at                   timestamptz not null default now()
);

-- ---- ideas + per-platform breakdown ----------------------------------------
create table if not exists public.ideas (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null,
  title      text not null,
  tag        text,
  emoji      text,
  summary    text,
  benefit    text,
  timing     text,
  cost_low   numeric,
  cost_high  numeric,
  status     text not null default 'new' check (status in ('new', 'active', 'paused', 'archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.idea_platforms (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null,
  idea_id    uuid not null references public.ideas (id) on delete cascade,
  platform   text not null check (platform in ('youtube', 'tiktok', 'facebook')),
  details    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---- tools + cost scenarios ------------------------------------------------
create table if not exists public.tools (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  name        text not null,
  category    text,
  purpose     text,
  when_needed text,
  price_low   numeric,
  price_high  numeric,
  unit        text,
  note        text,
  url         text,
  alts        jsonb not null default '[]'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.cost_scenarios (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  name        text not null,
  low         numeric not null default 0,
  high        numeric not null default 0,
  items       jsonb not null default '[]'::jsonb,
  description text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

-- ---- sources / videos / clips (pipeline — populated in Phase 2) -------------
create table if not exists public.sources (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null,
  type       text not null default 'youtube',
  url        text not null,
  active     boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.source_videos (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null,
  source_id         uuid references public.sources (id) on delete set null,
  platform_video_id text,
  title             text,
  url               text,
  duration_s        integer,
  downloaded        boolean not null default false,
  storage_path      text,
  status            text not null default 'new',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table if not exists public.clips (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null,
  source_video_id uuid references public.source_videos (id) on delete cascade,
  title           text,
  start_s         numeric,
  end_s           numeric,
  duration_s      numeric,
  vertical_path   text,
  thumb_path      text,
  virality_score  numeric,
  caption         text,
  hashtags        jsonb not null default '[]'::jsonb,
  status          text not null default 'draft' check (status in ('draft', 'approved', 'scheduled', 'published', 'failed')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- ---- publishing / accounts / metrics (Phase 3) -----------------------------
create table if not exists public.platform_accounts (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  platform         text not null check (platform in ('youtube', 'tiktok', 'facebook')),
  handle           text,
  access_token     text,   -- encrypted at the app layer (Constitution §8)
  refresh_token    text,   -- encrypted at the app layer
  token_expires_at timestamptz,
  scopes           jsonb not null default '[]'::jsonb,
  status           text not null default 'disconnected',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists public.posts (
  id                  uuid primary key default gen_random_uuid(),
  org_id              uuid not null,
  clip_id             uuid references public.clips (id) on delete cascade,
  platform            text not null check (platform in ('youtube', 'tiktok', 'facebook')),
  platform_account_id uuid references public.platform_accounts (id) on delete set null,
  scheduled_at        timestamptz,
  published_at        timestamptz,
  external_post_id    text,
  status              text not null default 'scheduled',
  error               text,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create table if not exists public.metrics (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  post_id      uuid references public.posts (id) on delete cascade,
  captured_at  timestamptz not null default now(),
  views        integer default 0,
  likes        integer default 0,
  comments     integer default 0,
  shares       integer default 0,
  watch_time_s numeric default 0,
  raw          jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create table if not exists public.reports (
  id           uuid primary key default gen_random_uuid(),
  org_id       uuid not null,
  period       text,
  summary      text,
  data         jsonb not null default '{}'::jsonb,
  generated_by text not null default 'system' check (generated_by in ('system', 'agent')),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- ---- jobs + agent (Phase 2/4) ----------------------------------------------
create table if not exists public.jobs (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null,
  type             text not null,
  payload          jsonb not null default '{}'::jsonb,
  status           text not null default 'queued',
  progress         integer not null default 0,
  logs             text,
  n8n_execution_id text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create table if not exists public.agent_chats (
  id          uuid primary key default gen_random_uuid(),
  org_id      uuid not null,
  role        text not null check (role in ('user', 'assistant', 'tool')),
  content     text,
  tool_name   text,
  tool_args   jsonb,
  tool_result jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table if not exists public.agent_actions (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null,
  action               text not null,
  args                 jsonb not null default '{}'::jsonb,
  result               jsonb,
  status               text not null default 'pending',
  requires_confirmation boolean not null default false,
  confirmed_by         uuid,
  confirmed_at         timestamptz,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

-- ---- indexes on org_id + key foreign keys ----------------------------------
create index if not exists idx_ideas_org on public.ideas (org_id);
create index if not exists idx_idea_platforms_idea on public.idea_platforms (idea_id);
create index if not exists idx_tools_org on public.tools (org_id);
create index if not exists idx_cost_scenarios_org on public.cost_scenarios (org_id);
create index if not exists idx_source_videos_org on public.source_videos (org_id);
create index if not exists idx_clips_org on public.clips (org_id);
create index if not exists idx_clips_source_video on public.clips (source_video_id);
create index if not exists idx_posts_org on public.posts (org_id);
create index if not exists idx_posts_clip on public.posts (clip_id);
create index if not exists idx_metrics_post on public.metrics (post_id);
create index if not exists idx_jobs_org on public.jobs (org_id);
create index if not exists idx_agent_chats_org on public.agent_chats (org_id);
create index if not exists idx_agent_actions_org on public.agent_actions (org_id);

-- ---- updated_at trigger on every table -------------------------------------
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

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
    execute format('drop trigger if exists trg_set_updated_at on public.%I;', t);
    execute format(
      'create trigger trg_set_updated_at before update on public.%I for each row execute function public.set_updated_at();',
      t
    );
  end loop;
end;
$$;
