-- ═══════════════════════════════════════════════════════════
--  Run this ONCE after 0056 (a link between two rows stays inside one organization, W-333). It changes nothing, so the
--  agent's read-only connection runs it too. It answers one row: every column must read `true`. It asks every link
--  between two tables that name an organization, so one added later without it reads `false` here as well.
--  Proven on a real Postgres: app/src/test/sql/tenant-links.test.ts.
-- ═══════════════════════════════════════════════════════════
with tenant as (
  -- a table whose rows belong to an organization, the first product's aside: closed to every role since 0018
  select c.oid, c.relname, a.attnum as org
    from pg_class c
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'org_id' and not a.attisdropped
   where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')
     and c.relname not in ('clips', 'idea_platforms', 'ideas', 'metrics', 'platform_accounts', 'posts', 'source_videos', 'sources')
), links as (
  select k.oid, k.conrelid, k.conkey, k.convalidated, k.confdeltype, k.confdelsetcols, child.org,
         child.relname || ' to ' || parent.relname as link,
         exists (
           select 1 from unnest(k.conkey, k.confkey) as pair (mine, theirs)
            where pair.mine = child.org and pair.theirs = parent.org
         ) as tied
    from pg_constraint k
    join tenant child on child.oid = k.conrelid
    join tenant parent on parent.oid = k.confrelid
   where k.contype = 'f'
)
select
  coalesce((select count(*) >= 29 and bool_and(tied) from links), false)
    as "0056 every link between two rows carries their organization",
  coalesce((select bool_and(convalidated) from links), false)
    as "each was checked against every row",
  coalesce((select count(*) >= 6 and bool_and(coalesce(cardinality(confdelsetcols) = 1 and confdelsetcols[1] <> org, false))
      from links where confdeltype = 'n'), false)
    as "a row let go of keeps its organization",
  coalesce((select bool_and(exists (
        select 1 from pg_index i
         where i.indrelid = l.conrelid and i.indisvalid
           -- its first column beside the organization is the link's own
           and (select n.col from unnest(i.indkey::int2[]) with ordinality as n (col, place)
                 where n.col <> l.org order by n.place limit 1) = any (l.conkey)
           -- and where it holds some of the rows, those are the rows that have the link
           and coalesce(pg_get_expr(i.indpred, i.indrelid) ~ '^\(\w+ IS NOT NULL\)$', true)
      )) from links l), false)
    as "a parent that goes finds its rows by an index";
