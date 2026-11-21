-- 0026 — The functions behind row-level security answer only signed-in people, and the triggers answer nobody
--         through the API (ISSUES W-123, 2026-11-21).
--
-- Supabase's security linter named eight SECURITY DEFINER functions in `public` that the anon key and every
-- signed-in person could call through `/rest/v1/rpc/<name>`, and `set_updated_at` without a fixed search_path.
-- None of them leaked anything (each answers about the caller alone, and the two triggers cannot be called as
-- functions), but each was a door with no reason to be open. Read on production before this was written:
--   · every one carried EXECUTE for PUBLIC, anon, authenticated and service_role;
--   · the anon key still held SELECT (and REFERENCES, TRIGGER) on seven tables whose policies, all `to public`,
--     ask `is_org_member`, which is false without a session, so anon read nothing there, by way of the function;
--   · no code of ours reads those tables without a session: the dashboard's reads come after the session is
--     checked, and the invitation page reads with the server's client after it requires a signed-in person.

-- 1) The anon key holds nothing on the seven tables. Without a grant a request is refused before any policy runs,
--    so the policies' function is never reached as anon (step 2 takes anon's EXECUTE away).
revoke all on table
  public.organizations,
  public.memberships,
  public.profiles,
  public.engine_connections,
  public.workflow_installs,
  public.workflow_runs,
  public.managed_servers
from anon;

-- 2) The helpers the policies call: signed-in people (the policies run as them) and the server, nobody else.
revoke execute on function
  public.auth_org_id(),
  public.auth_org_ids(),
  public.is_org_member(uuid),
  public.org_role(uuid),
  public.can_write_org(uuid),
  public.can_administer_org(uuid)
from public, anon;

grant execute on function
  public.auth_org_id(),
  public.auth_org_ids(),
  public.is_org_member(uuid),
  public.org_role(uuid),
  public.can_write_org(uuid),
  public.can_administer_org(uuid)
to authenticated, service_role;

-- 3) Trigger functions are run by their triggers, never through the API. Postgres checks EXECUTE when a trigger
--    is created, not when it fires, so every trigger keeps firing for whoever writes the row (the SQL test shows
--    it with a role that holds no EXECUTE at all).
revoke execute on function
  public.guard_last_owner(),
  public.handle_new_user(),
  public.set_updated_at()
from public, anon, authenticated;

-- 4) set_updated_at resolves names against an empty search path; now() lives in pg_catalog, which is always read.
alter function public.set_updated_at() set search_path = '';
