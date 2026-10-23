-- ════════════════════════════════════════════════════════════════════════════
--  0017 — the tenancy tables are written by the server only  (ISSUES SEC-37, SEC-38, SEC-39)
-- ════════════════════════════════════════════════════════════════════════════
--
--  WHY. 0014 gave `organizations`, `memberships` and `invitations` write
--  policies gated on `can_administer_org()` — true for owners AND admins —
--  while the application's own rule (`lib/org/types.ts`) keeps role changes,
--  owner invitations and renaming the organization for owners. The two rules
--  disagreed (ISSUES W-4 said they could), and the database's was the weaker
--  one. A signed-in user holds a session JWT and the public anon key, so
--  anything a policy allows is reachable through PostgREST directly, whatever
--  the interface hides. Proven on a real Postgres in
--  `app/src/test/sql/tenancy.test.ts` before this file existed:
--
--    · an admin could set their own membership to `owner`, then delete the
--      real owner — a full takeover of the organization (SEC-38);
--    · every member, viewers included, could read every pending invitation's
--      `token` — and a token is the capability to join with its role, so a
--      viewer could redeem an owner invitation with a second account (SEC-37);
--    · anyone with the public anon key — no account needed — could call
--      `provision_org()` and create an organization owned by any user id
--      (SEC-39).
--
--  WHAT. No client role writes these three tables any more, no client role
--  reads `invitations` at all, and no client role may execute
--  `provision_org()`. Every legitimate write already goes through
--  `lib/org/actions.ts` with the service role, after `can()` has checked the
--  caller — that file, and the `provision_org()` / `handle_new_user()`
--  SECURITY DEFINER functions it and the signup trigger call, are now the only
--  writers. Reading the roster and the organization stays open to members
--  (row-level security unchanged).
--
--  SAFE TO RUN TWICE. `drop policy if exists` and `revoke` are idempotent.
--  Independent of 0016: run it before or after.
--
--  Undo (do not, unless the server-side rule moves back into SQL): re-create
--  the 0014 write policies and grants for `authenticated`.
-- ════════════════════════════════════════════════════════════════════════════

begin;

-- ── organizations: members read; renaming is an owner action on the server ──
drop policy if exists organizations_write on public.organizations;
revoke insert, update, delete, truncate on public.organizations from anon, authenticated;

-- ── memberships: members read the roster; joins, role changes and removals
--    are server actions (accept an invitation, change role, remove member) ──
drop policy if exists memberships_insert on public.memberships;
drop policy if exists memberships_update on public.memberships;
drop policy if exists memberships_delete on public.memberships;
revoke insert, update, delete, truncate on public.memberships from anon, authenticated;

-- ── invitations: the token is the capability — no client reads or writes it ─
drop policy if exists invitations_read on public.invitations;
drop policy if exists invitations_insert on public.invitations;
drop policy if exists invitations_update on public.invitations;
drop policy if exists invitations_delete on public.invitations;
revoke all on public.invitations from anon, authenticated;

-- ── provision_org: only the server creates an organization (SEC-39) ────────
--    It is SECURITY DEFINER, so it writes past every policy above, and it
--    takes the new owner as an argument. Postgres grants EXECUTE on a new
--    function to PUBLIC, and Supabase's default privileges add anon and
--    authenticated — so anyone holding the public anon key could call
--    `rpc/provision_org` and create an organization owned by any user id, or
--    take any handle first. `createOrg` calls it with the service role only.
revoke execute on function public.provision_org(text, text, uuid) from public, anon, authenticated;
grant execute on function public.provision_org(text, text, uuid) to service_role;

commit;

-- ════════════════════════════════════════════════════════════════════════════
--  AFTER RUNNING THIS, VERIFY (Supabase → SQL Editor):
--
--    -- no write policy left on the three tables; only the two read policies
--    select tablename, policyname, cmd from pg_policies
--     where schemaname = 'public' and tablename in ('organizations', 'memberships', 'invitations')
--     order by 1, 2;
--    -- expect: memberships_read (SELECT), organizations_read (SELECT) — nothing else
--
--    -- the API roles keep SELECT on the two readable tables and nothing on invitations
--    select table_name, grantee, string_agg(privilege_type, ', ' order by privilege_type)
--      from information_schema.role_table_grants
--     where table_schema = 'public' and table_name in ('organizations', 'memberships', 'invitations')
--       and grantee in ('anon', 'authenticated')
--     group by 1, 2 order by 1, 2;
--
--    -- only the server may provision an organization
--    select has_function_privilege('anon', 'public.provision_org(text, text, uuid)', 'execute') as anon,
--           has_function_privilege('authenticated', 'public.provision_org(text, text, uuid)', 'execute') as signed_in,
--           has_function_privilege('service_role', 'public.provision_org(text, text, uuid)', 'execute') as server;
--    -- expect: false, false, true
-- ════════════════════════════════════════════════════════════════════════════
