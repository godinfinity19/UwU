import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'

/**
 * ── The migrations, run on a real Postgres before the owner pastes them ─────
 *
 * Nobody but the owner can run DDL against production (ISSUES §3 «Supabase
 * DDL»), so until now a migration was checked by reading it. This boots
 * Postgres compiled to WebAssembly (PGlite — the real server, not a mock),
 * adds the handful of things Supabase provides that the migrations assume, and
 * applies `supabase/migrations/*.sql` in order. A syntax error, a policy that
 * does not do what its comment says, or a grant that opens more than intended
 * fails a test here instead of in the owner's SQL editor.
 *
 * What it is not: Supabase. PostgREST, GoTrue and Storage are absent; `auth`
 * is three objects. Row-level security, grants, triggers and SECURITY DEFINER
 * functions are Postgres's own, and those are what the tests are about.
 */

const MIGRATIONS_DIR = fileURLToPath(new URL('../../../../supabase/migrations/', import.meta.url))

/** What a Supabase project has before the first migration runs. */
const SUPABASE_BASELINE = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key,
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
-- Supabase reads the caller from the request's JWT; the tests set the same settings.
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb
$$;
grant usage on schema auth to anon, authenticated, service_role;
grant execute on all functions in schema auth to anon, authenticated, service_role;

create schema storage;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);

-- Supabase's default privileges on public: every new table, sequence and
-- function is granted to the three API roles; row-level security is what narrows it.
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`

export function migrationFiles(): string[] {
  return readdirSync(MIGRATIONS_DIR)
    .filter((name) => /^\d{4}_.+\.sql$/.test(name))
    .sort()
}

/** One migration file as the owner pastes it, so a test can run it again on a database that already has data. */
export function readMigration(name: string): string {
  return readFileSync(join(MIGRATIONS_DIR, name), 'utf8')
}

/** The statements a migration's header names under a bare `-- Undo:`, as whoever takes it back runs them. */
export function undoOf(name: string): string {
  return readMigration(name).match(/^-- Undo:\n((?:--   .*\n)+)/m)?.[1]?.replace(/^--   /gm, '') ?? ''
}

/**
 * The default Supabase announced on 2026-04-28 (github.com/orgs/supabase/discussions/45329): a new table
 * in `public` is no longer granted to the three API roles — for new projects from 2026-05-30, for
 * existing ones from 2026-10-30. Production still had the baseline's default on 2026-11-12, so the
 * migrations up to 0019 were written under it, and every later one is also run under this one.
 */
const ANNOUNCED_DEFAULT = `
alter default privileges in schema public revoke select, insert, update, delete on tables from anon, authenticated, service_role;
alter default privileges in schema public revoke usage, select on sequences from anon, authenticated, service_role;
`
const LAST_MIGRATION_BEFORE_THE_ANNOUNCED_DEFAULT = 19

/** Which default privileges the project has: the one production has today, or the one Supabase announced. */
export type ProjectDefaults = 'today' | 'announced'

/**
 * Databases already built in this file, as Postgres left them on disk, the newest last. Running every migration takes
 * about 3.5 seconds and opening a copy half a second, and a suite that checks each migration's before and after asks
 * for dozens. A copy is some 45 MB, so only the last few are kept.
 */
type Built = { readonly defaults: ProjectDefaults; readonly migrations: number; readonly files: Blob | File }
const KEPT = 4
const built: Built[] = []

/**
 * A fresh database with the Supabase baseline and the migrations applied in
 * order — all of them, or those up to and including `through` (a file name),
 * so a test can show a hole before the migration that closes it; a name no migration
 * has is refused, or it would run them all and show nothing. With
 * `defaults: 'announced'`, every migration after 0019 meets the default Supabase announced.
 * Every call answers a database of its own; one that was built before is opened from a copy
 * taken before any test touched it, and only the migrations after it are run.
 */
export async function freshDatabase({ through, defaults = 'today' }: { through?: string; defaults?: ProjectDefaults } = {}): Promise<PGlite> {
  const names = migrationFiles()
  if (through !== undefined && !names.includes(through)) throw new Error(`no migration is named ${through}`)
  const wanted = through === undefined ? names.length : names.indexOf(through) + 1

  const start = built.filter((one) => one.defaults === defaults && one.migrations <= wanted).sort((a, b) => b.migrations - a.migrations)[0]
  const db = await PGlite.create({ extensions: { pgcrypto }, ...(start ? { loadDataDir: start.files } : {}) })
  if (!start) await db.exec(SUPABASE_BASELINE)
  if (start?.migrations === wanted) return db

  for (const name of names.slice(start?.migrations ?? 0, wanted)) await apply(db, name, defaults)
  built.push({ defaults, migrations: wanted, files: await db.dumpDataDir('none') })
  if (built.length > KEPT) built.shift()
  return db
}

async function apply(db: PGlite, name: string, defaults: ProjectDefaults): Promise<void> {
  if (defaults === 'announced' && Number(name.slice(0, 4)) === LAST_MIGRATION_BEFORE_THE_ANNOUNCED_DEFAULT + 1) await db.exec(ANNOUNCED_DEFAULT)
  try {
    await db.exec(readMigration(name))
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    throw new Error(`migration ${name} failed: ${reason}`)
  }
}

export type TestUser = { readonly id: string; readonly email: string }

/** Insert an auth user the way GoTrue does; `handle_new_user` provisions their profile and first organization. */
export async function createUser(db: PGlite, email: string, name = email.split('@')[0] ?? 'user'): Promise<TestUser> {
  const res = await db.query<{ id: string }>(
    `insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), $1, jsonb_build_object('full_name', $2::text)) returning id`,
    [email, name],
  )
  const id = res.rows[0]?.id
  if (!id) throw new Error('auth.users insert returned no id')
  return { id, email }
}

type ApiRole = 'anon' | 'authenticated' | 'service_role'

/** Run `fn` as one of the three API roles, with the JWT settings PostgREST would set for it. */
async function withRole<T>(db: PGlite, role: ApiRole, user: TestUser | null, fn: () => Promise<T>, claims: object = {}): Promise<T> {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false), set_config('request.jwt.claims', $2, false)`, [
    user?.id ?? '',
    user ? JSON.stringify({ sub: user.id, email: user.email, role, ...claims }) : '',
  ])
  await db.exec(`set role ${role}`)
  try {
    return await fn()
  } finally {
    await db.exec(`reset role; select set_config('request.jwt.claim.sub', '', false), set_config('request.jwt.claims', '', false)`)
  }
}

/**
 * Run `fn` as `user` through the `authenticated` role — the same role and the
 * same JWT settings PostgREST would use for a request carrying their session,
 * and whatever other claims the case needs of it.
 */
export function asUser<T>(db: PGlite, user: TestUser, fn: () => Promise<T>, claims: object = {}): Promise<T> {
  return withRole(db, 'authenticated', user, fn, claims)
}

/** Run `fn` holding only the public anon key — what anyone who has loaded the site holds. */
export function asAnon<T>(db: PGlite, fn: () => Promise<T>): Promise<T> {
  return withRole(db, 'anon', null, fn)
}

/** Run `fn` as the server: the service role, which bypasses row-level security. */
export function asServiceRole<T>(db: PGlite, fn: () => Promise<T>): Promise<T> {
  return withRole(db, 'service_role', null, fn)
}

export type Attempt = { ok: true; rows: number } | { ok: false; error: string; code: string | null }

/** The SQLSTATE Postgres attached to an error (`42501` permission denied, `23505` unique violation). */
function sqlStateOf(error: unknown): string | null {
  return typeof error === 'object' && error !== null && 'code' in error && typeof error.code === 'string' ? error.code : null
}

/**
 * The outcome of one statement as a value, so a test can assert a refusal without try/catch noise. `rows` is what a
 * read found or a write touched: PGlite calls a SELECT's `affectedRows` 0 whatever it found, so the rows count first.
 */
export async function attempt(db: PGlite, sql: string, params: unknown[] = []): Promise<Attempt> {
  try {
    const res = await db.query(sql, params)
    return { ok: true, rows: res.rows.length || (res.affectedRows ?? 0) }
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error), code: sqlStateOf(error) }
  }
}
