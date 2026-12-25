import type { PGlite } from '@electric-sql/pglite'

/**
 * What a migration can change without a row of the product's: read as text, so that two databases can be held against
 * each other. Of `auth` and `storage`, which are not ours, what it can hang on them: functions, triggers, policies and
 * buckets; and of the database, what a new object will be granted.
 */
const PARTS = {
  tables: `select c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity,
      (select array_agg(a::text order by a::text) from unnest(c.relacl) a) as acl, obj_description(c.oid, 'pg_class') as said
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p', 'S') order by 1`,
  columns: `select a.attrelid::regclass::text as of, a.attname, format_type(a.atttypid, a.atttypmod) as type, a.attnotnull,
      pg_get_expr(d.adbin, d.adrelid) as fallback, (select array_agg(g::text order by g::text) from unnest(a.attacl) g) as acl,
      col_description(a.attrelid, a.attnum) as said
    from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p') and a.attnum > 0 and not a.attisdropped order by 1, 2`,
  constraints: `select conrelid::regclass::text as of, conname, pg_get_constraintdef(oid) as rule, convalidated from pg_constraint
    where connamespace = 'public'::regnamespace order by 1, 2`,
  indexes: `select indexdef from pg_indexes where schemaname = 'public' order by 1`,
  functions: `select p.oid::regprocedure::text as name, pg_get_functiondef(p.oid) as body,
      (select array_agg(a::text order by a::text) from unnest(p.proacl) a) as acl, obj_description(p.oid, 'pg_proc') as said
    from pg_proc p where p.pronamespace in ('public'::regnamespace, 'auth'::regnamespace, 'storage'::regnamespace)
      and p.prokind in ('f', 'p') order by 1`,
  triggers: `select pg_get_triggerdef(t.oid) as rule, t.tgenabled from pg_trigger t join pg_class c on c.oid = t.tgrelid
    where c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace, 'storage'::regnamespace) and not t.tgisinternal order by 1`,
  policies: `select schemaname, tablename, policyname, permissive, roles::text, cmd, qual, with_check from pg_policies
    where schemaname in ('public', 'auth', 'storage') order by 1, 2, 3`,
  defaults: `select pg_get_userbyid(d.defaclrole) as owner, coalesce(n.nspname, '') as schema, d.defaclobjtype,
      (select array_agg(a::text order by a::text) from unnest(d.defaclacl) a) as acl
    from pg_default_acl d left join pg_namespace n on n.oid = d.defaclnamespace order by 1, 2, 3`,
  buckets: `select id, name, public, file_size_limit, allowed_mime_types from storage.buckets order by id`,
  types: `select t.typname, (select array_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid) as labels
    from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype in ('e', 'd') order by 1`,
} as const

/**
 * Everything of `public` but its rows (tables, columns, keys, indexes, functions, triggers, policies and who may do
 * what), the functions, triggers, policies and buckets of `auth` and `storage`, and the default privileges.
 */
export async function shapeOf(db: PGlite): Promise<Readonly<Record<keyof typeof PARTS, readonly unknown[]>>> {
  const read = async (sql: string): Promise<readonly unknown[]> => (await db.query(sql)).rows
  return {
    tables: await read(PARTS.tables),
    columns: await read(PARTS.columns),
    constraints: await read(PARTS.constraints),
    indexes: await read(PARTS.indexes),
    functions: await read(PARTS.functions),
    triggers: await read(PARTS.triggers),
    policies: await read(PARTS.policies),
    types: await read(PARTS.types),
    defaults: await read(PARTS.defaults),
    buckets: await read(PARTS.buckets),
  }
}
