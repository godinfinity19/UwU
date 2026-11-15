-- ════════════════════════════════════════════════════════════════════════════
--  Run this ONCE in Supabase → SQL Editor after pasting 0020, and before the
--  Deploy that reads it (ADR-102). It changes nothing. It answers one row: every
--  column must read `true`. A `false` names what is not as the code expects.
--  Proven on a real Postgres: app/src/test/sql/owner-check.test.ts.
--  Ran on production on 2026-11-14, right after 0020 was applied: all true.
--
--  Both tables are the server's only (ADR-108): no client role may read them,
--  so SELECT is checked for the clients too, column grants included.
-- ════════════════════════════════════════════════════════════════════════════
select
  exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'publishing_accounts' and column_name = 'token_ciphertext')
    as "0020 accounts table",
  exists (select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'publications' and column_name = 'permalink')
    as "0020 publications table",
  coalesce((select relrowsecurity from pg_class where oid = to_regclass('public.publishing_accounts'))
    and (select relrowsecurity from pg_class where oid = to_regclass('public.publications')), false)
    as "row level security on both",
  coalesce(not has_any_column_privilege('anon', to_regclass('public.publishing_accounts'), 'SELECT,INSERT,UPDATE')
    and not has_table_privilege('anon', to_regclass('public.publishing_accounts'), 'DELETE,TRUNCATE')
    and not has_any_column_privilege('authenticated', to_regclass('public.publishing_accounts'), 'SELECT,INSERT,UPDATE')
    and not has_table_privilege('authenticated', to_regclass('public.publishing_accounts'), 'DELETE,TRUNCATE')
    and not has_any_column_privilege('anon', to_regclass('public.publications'), 'SELECT,INSERT,UPDATE')
    and not has_table_privilege('anon', to_regclass('public.publications'), 'DELETE,TRUNCATE')
    and not has_any_column_privilege('authenticated', to_regclass('public.publications'), 'SELECT,INSERT,UPDATE')
    and not has_table_privilege('authenticated', to_regclass('public.publications'), 'DELETE,TRUNCATE'), false)
    as "no client reads or writes either",
  coalesce(has_table_privilege('service_role', to_regclass('public.publishing_accounts'), 'SELECT')
    and has_table_privilege('service_role', to_regclass('public.publishing_accounts'), 'INSERT')
    and has_table_privilege('service_role', to_regclass('public.publishing_accounts'), 'UPDATE')
    and has_table_privilege('service_role', to_regclass('public.publishing_accounts'), 'DELETE')
    and has_table_privilege('service_role', to_regclass('public.publications'), 'SELECT')
    and has_table_privilege('service_role', to_regclass('public.publications'), 'INSERT')
    and has_table_privilege('service_role', to_regclass('public.publications'), 'UPDATE')
    and has_table_privilege('service_role', to_regclass('public.publications'), 'DELETE'), false)
    as "the server reads and writes both",
  exists (select 1 from pg_constraint
    where conrelid = to_regclass('public.publishing_accounts') and conname = 'publishing_accounts_instagram_has_page')
    as "instagram needs a page",
  exists (select 1 from pg_constraint
    where conrelid = to_regclass('public.publications') and conname = 'publications_once')
    as "a clip once per account",
  (select count(*) from pg_trigger
    where tgname = 'trg_set_updated_at'
      and tgrelid in (to_regclass('public.publishing_accounts'), to_regclass('public.publications'))) = 2
    as "updated_at kept on both";
