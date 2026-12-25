// What a database holds, said so that two can be compared: every table's rows, the roles, the policies and the files.
import { psql } from '../lib/stacks.mjs'
import { docker } from '../lib/shell.mjs'

const SUPER = { user: 'supabase_admin' }

/** `schema.table rows digest` for every table outside PostgreSQL's own schemas. */
export function tables(stack, schemas) {
  const only = schemas ? `and schemaname in (${schemas.map((s) => `'${s}'`).join(',')})` : ''
  const names = psql(stack, `select format('%I.%I', schemaname, tablename) from pg_tables where schemaname not in ('pg_catalog','information_schema') ${only} order by 1`, SUPER).split('\n')
  return names.map((name) => `${name} ${psql(stack, `select count(*) || ' ' || coalesce(md5(string_agg(t::text, chr(10) order by t::text)), '-') from ${name} t`, SUPER)}`)
}

export const digest = (stack) => tables(stack).join('\n')

export const roles = (stack) =>
  psql(stack, `select rolname, rolsuper, rolbypassrls, rolcanlogin, coalesce((select string_agg(g.rolname, ',' order by g.rolname) from pg_auth_members m join pg_roles g on g.oid = m.roleid where m.member = r.oid and g.rolname not in ('uwu_copy', 'uwu_ops')), '') from pg_roles r where rolname !~ '^pg_' and rolname not in ('uwu_copy', 'uwu_ops') order by 1`, SUPER)

export const policies = (stack) =>
  psql(stack, `select schemaname, tablename, policyname, permissive, roles::text, cmd, coalesce(qual,''), coalesce(with_check,'') from pg_policies order by 1,2,3`, SUPER)

export const grants = (stack) =>
  psql(stack, `select table_schema, table_name, grantee, privilege_type from information_schema.role_table_grants where table_schema in ('public','auth','storage') order by 1,2,3,4`, SUPER)

/** Every file of the storage volume with its digest. */
export const files = (stack) =>
  docker(['run', '--rm', '--network', 'none', '-v', `${stack.project}_files:/files:ro`, 'alpine:3.20', 'sh', '-c', 'cd /files && find . -type f -exec sha256sum {} + | sort -k2'])

export function compare(world, report) {
  const { old, new: next } = world.stacks
  const data = ['auth', 'public', 'storage']
  // each service writes when it applied its own migrations; the server's compare knows that too
  const theirs = /^(storage\.migrations|auth\.schema_migrations) /
  const [was, is] = [old, next].map((stack) => tables(stack, data).filter((line) => !theirs.test(line)))
  const differing = was.filter((line) => !is.includes(line)).map((line) => line.split(' ')[0])
  report.ok(differing.length === 0 && was.length === is.length, `${is.length} tables hold the same rows and digests${differing.length ? `; differing: ${differing.join(', ')}` : ''}`)
  report.ok(roles(old) === roles(next), `the roles are the same (${roles(next).split('\n').length})`)
  report.ok(policies(old) === policies(next), `the policies are the same (${policies(next).split('\n').length})`)
  report.ok(grants(old) === grants(next), `the table grants are the same (${grants(next).split('\n').length})`)
  report.ok(files(old) === files(next), `the files are the same (${files(next).trim().split('\n').length})`)
}
