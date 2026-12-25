#!/usr/bin/env bash
# The live database copied beside itself, read only on that side, laid into this stack, and compared. As root.
#   quiet     has the old one stopped being written to? Its counters, twice, ten seconds apart
#   take      one picture of it (pg_dump, one snapshot) as the role uwu_copy, which can write nothing there
#   lay       that picture into this database, all or nothing. What was in this one goes. Refused once LIVE lies in the stack
#   files     every stored file the picture names, by its version: what is here already is not fetched again
#   compare   both sides asked the same questions at the same time: rows, columns, rules, functions, rights
#   settled   the same, but for what a sign-in alone leaves behind: last sign-ins, sessions, links. Sessions may be more here,
#             never fewer: one that was closed here and is open there would open again. For the way back, before the site opens
#   forget    the picture away (the files stay: they are the store's own)
# Several in one go: copy.sh quiet take lay files compare
# Where the old one is: OLD_DATABASE, OLD_ROOT and OLD_FILES in settings.env. Its secrets, DATABASE_COPY_PASSWORD and
# SUPABASE_SERVICE_ROLE_KEY: from the environment, or sealed to this machine.
set -euo pipefail
umask 077
. "$(dirname "$0")/../lib.sh"; load
M=${UWU_PICTURE:-$H/../data-move} IMAGE=$(docker inspect "$STACK-db-1" --format '{{.Config.Image}}')
OLD="$OLD_DATABASE connect_timeout=15${OLD_ROOT:+ sslmode=verify-full sslrootcert=/root.pem}"
W=$(mktemp -d -p /run uwu-copy.XXXXXX); trap 'rm -rf "$W"' EXIT
PGPASSWORD=$(held DATABASE_COPY_PASSWORD); export PGPASSWORD
old() { local tool=$1; shift; docker run --rm -i --network host -e PGPASSWORD ${OLD_ROOT:+-v "$OLD_ROOT:/root.pem:ro"} --entrypoint "$tool" "$IMAGE" "$OLD" "$@"; }
new() { docker exec -i "$STACK-db-1" psql -U supabase_admin -h /var/run/postgresql -d postgres -X -q -At -v ON_ERROR_STOP=1 "$@"; }
OURS='public|supabase_migrations|launch_backup_[0-9]+'

quiet() { # sign-in keeps its own clock on tokens and sessions, so its tables count too
  local q="select coalesce(sum(n_tup_ins + n_tup_upd + n_tup_del), 0) from pg_stat_all_tables where schemaname in ('public', 'auth', 'storage')" one two
  one=$(old psql -X -At -c "$q"); sleep 10; two=$(old psql -X -At -c "$q")
  if [ "$one" = "$two" ]; then echo "ok   nothing was written there in ten seconds"; else echo "STILL WRITTEN TO: $((two - one)) changes in ten seconds" >&2; exit 4; fi
}

take() {
  local began=$SECONDS; install -d "$M"
  # whole schemas for what is the product's; sign-in and storage are the services' own, at the same level on both sides
  old pg_dump -Fc -n public -n supabase_migrations -n 'launch_backup_*' -n auth -n storage > "$M/.picture"
  mv "$M/.picture" "$M/picture"; echo "picture taken in $((SECONDS - began)) s, $(du -h "$M/picture" | cut -f1)"
}

lay() {
  rm -f "$H/COMPARED"
  [ ! -e "$H/LIVE" ] || { echo "ours serves the product: nothing is laid over it" >&2; exit 9; }
  local began=$SECONDS level='select (select max(version) from auth.schema_migrations), (select max(id) from storage.migrations)'
  [ "$(old psql -X -At -c "$level")" = "$(new -c "$level")" ] || { echo "the services are not at the same level on both sides" >&2; exit 6; }
  docker run --rm -i --network none --entrypoint pg_restore "$IMAGE" -l < "$M/picture" > "$W/list"
  awk -v ours="^($OURS)\$" '/^;/ {next} { line=$0; sub(/^[0-9]+; [0-9]+ [0-9]+ /, "", line) }
    line ~ /^(TABLE DATA|SEQUENCE SET) (auth|storage) / { if (line !~ / (auth schema_migrations|storage migrations) /) print; next }
    line ~ /^SCHEMA - public / { next }  # made above, as initdb makes it
    line ~ /^TRIGGER auth users on_auth_user_created / { print; next }
    { n=split(line, word, " "); for (i=1; i<=n; i++) if (word[i] ~ ours) { print; next } }' "$W/list" > "$W/chosen"
  # pg_restore reads its list from a file inside its container
  docker run --rm -i --network none -v "$W/chosen:/chosen:ro" --user 0 --entrypoint pg_restore "$IMAGE" -L /chosen -f - < "$M/picture" > "$W/lay.sql"
  { echo "do \$\$ begin if not exists (select from pg_roles where rolname = 'uwu_ops') then create role uwu_ops; end if; end \$\$;"
    if [ -s /etc/credstore.encrypted/journal-password ]; then
      echo "alter role uwu_ops login password '$(systemd-creds decrypt --quiet --name=journal-password /etc/credstore.encrypted/journal-password - 2>/dev/null | tr -d '\n' | python3 -I /usr/local/share/uwu-ops/scram-verifier.py)';"
    fi
    echo "grant uwu_ops to postgres;"
    cat <<'SQL'
set session_replication_role = replica;
do $$ declare s text; begin
  for s in select nspname from pg_namespace where nspname in ('public', 'supabase_migrations') or nspname like 'launch\_backup\_%' loop execute format('drop schema %I cascade', s); end loop;
  execute (select 'truncate ' || string_agg(format('%I.%I', schemaname, tablename), ', ') || ' restart identity cascade' from pg_tables
           where schemaname in ('auth', 'storage') and (schemaname, tablename) not in (('auth', 'schema_migrations'), ('storage', 'migrations')));
end $$;
create schema public; alter schema public owner to pg_database_owner; grant usage on schema public to public; comment on schema public is 'standard public schema';
SQL
    cat "$W/lay.sql"; echo "reset all; notify pgrst, 'reload schema';"; } > "$W/all.sql"
  new --single-transaction < "$W/all.sql" > "$W/said" 2>&1 || { echo "not laid; ours is as it was:"; grep -v '^$' "$W/said" | sed -E "s/SCRAM[^']+/<verifier>/g" | tail -8; exit 7; }
  echo "laid in $((SECONDS - began)) s: $(wc -l < "$W/chosen") parts"
}

files() {
  local began=$SECONDS
  new -c "select coalesce(json_agg(json_build_object('path', bucket_id || '/' || name, 'version', version, 'kind', metadata->>'mimetype', 'keep', metadata->>'cacheControl', 'size', (metadata->>'size')::bigint, 'tag', metadata->>'eTag')), '[]') from storage.objects" > "$W/objects"
  KEY=$(held SUPABASE_SERVICE_ROLE_KEY) python3 -I - "$W/objects" "$(docker volume inspect "${STACK}_files" --format '{{.Mountpoint}}')/uwu/uwu" "$OLD_FILES" <<'PY'
import hashlib, json, os, re, sys, urllib.parse, urllib.request
from concurrent.futures import ThreadPoolExecutor
listed, store, source = sys.argv[1:]
objects, key, PART = json.load(open(listed)), os.environ['KEY'], 16 << 20

def tag_of(path, parts):
    """What the old store wrote down when the file came: its md5, or the md5 of the md5s of its parts."""
    with open(path, 'rb') as file: pieces = [hashlib.md5(piece).digest() for piece in iter(lambda: file.read(PART), b'')]
    if parts: return f"{hashlib.md5(b''.join(pieces)).hexdigest()}-{len(pieces)}"
    with open(path, 'rb') as file: return hashlib.file_digest(file, 'md5').hexdigest()

def is_whole(path, one):
    tag = one['tag'].strip('"')
    return os.path.getsize(path) == one['size'] and tag_of(path, '-' in tag) == tag

def bring(one):
    folder = os.path.join(store, one['path']); path = os.path.join(folder, one['version'])
    if os.path.realpath(path) != path or not path.startswith(store + '/'): raise SystemExit('a name that leaves the store')
    if os.path.exists(path) and is_whole(path, one): return 0
    os.umask(0o022); os.makedirs(folder, exist_ok=True); fresh = path + '.part'
    headers = {'apikey': key} | ({} if key.startswith('sb_') else {'authorization': f'Bearer {key}'})
    with urllib.request.urlopen(urllib.request.Request(source + urllib.parse.quote(one['path']), headers=headers), timeout=60) as answer, open(fresh, 'wb') as file:
        while piece := answer.read(1 << 20): file.write(piece)
    if not is_whole(fresh, one): os.unlink(fresh); raise SystemExit('a file did not come whole; run it again')
    os.setxattr(fresh, 'user.supabase.content-type', (one['kind'] or 'application/octet-stream').encode()); os.setxattr(fresh, 'user.supabase.cache-control', (one['keep'] or 'no-cache').encode())
    os.replace(fresh, path); return one['size']

with ThreadPoolExecutor(4) as hands: brought = list(hands.map(bring, objects))
known = {os.path.join(store, one['path'], one['version']) for one in objects}
stray = [os.path.join(d, f) for d, _, names in os.walk(store) for f in names if os.path.join(d, f) not in known]
for path in stray: os.unlink(path)
print(f"ok   files: all {len(objects)} are byte for byte what the old store wrote down; {sum(1 for b in brought if b)} fetched now ({sum(brought) / 1e6:.0f} MB), {len(stray)} no longer named and taken away")
PY
  echo "files done in $((SECONDS - began)) s"
}

ask() { # <schemas as a condition>: nothing is made on either side, not even a temporary view
  cat <<SQL
set timezone = 'UTC'; set datestyle = 'ISO, MDY'; set intervalstyle = 'postgres'; set search_path = ''; set statement_timeout = '60s';
select format('select %L || count(*) || '' '' || coalesce(md5(string_agg(md5(t::text), '''' order by md5(t::text) collate "C")), ''-'') from %I.%I t;', 'rows ' || schemaname || '.' || tablename || ' ', schemaname, tablename) from pg_tables where $1 order by 1
\gexec
SQL
  sed "s/@KEPT@/$1/g" <<'SQL'
select 'account ' || md5((to_jsonb(u) - '{last_sign_in_at,updated_at,recovery_token,recovery_sent_at}'::text[])::text) from auth.users u;
select 'session ' || md5(s.id::text) from auth.sessions s where exists (select from auth.refresh_tokens r where r.session_id = s.id and not r.revoked);
select 'column ' || n.nspname || '.' || c.relname || '.' || attname || ' ' || format_type(atttypid, atttypmod) || ' ' || attnotnull::text || attidentity::text || attgenerated::text || ' ' || coalesce(pg_get_expr(adbin, adrelid), '') from pg_attribute a join pg_class c on c.oid = attrelid join pg_namespace n on n.oid = c.relnamespace left join pg_attrdef d on d.adrelid = attrelid and d.adnum = attnum cross join lateral (select n.nspname as schemaname) k where @KEPT@ and attnum > 0 and not attisdropped and c.relkind in ('r', 'v', 'm', 'p');
select 'relation ' || n.nspname || '.' || c.relname || ' ' || c.relkind::text || ' ' || c.relowner::regrole::text || ' rls ' || c.relrowsecurity::text || c.relforcerowsecurity::text || ' ' || coalesce(array_to_string(c.reloptions, ','), '-') || ' ' || coalesce((select string_agg(x::text, ' ' order by x::text collate "C") from unnest(c.relacl) x where x::text not like 'uwu_copy=%'), '-') || ' ' || case when c.relkind in ('v', 'm') then md5(pg_get_viewdef(c.oid)) else '' end from pg_class c join pg_namespace n on n.oid = c.relnamespace cross join lateral (select n.nspname as schemaname) k where @KEPT@ and c.relkind in ('r', 'v', 'm', 'p', 'S');
select 'index ' || schemaname || ' ' || indexdef from pg_indexes where @KEPT@;
select 'constraint ' || conrelid::regclass::text || ' ' || conname || ' ' || convalidated::text || ' ' || pg_get_constraintdef(o.oid) from pg_constraint o join pg_namespace n on n.oid = connamespace cross join lateral (select n.nspname as schemaname) k where @KEPT@ and conrelid <> 0;
select 'trigger ' || tgenabled::text || ' ' || pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid = tgrelid join pg_namespace n on n.oid = c.relnamespace cross join lateral (select n.nspname as schemaname) k where @KEPT@ and not tgisinternal;
select 'policy ' || schemaname || '.' || tablename || ' ' || policyname || ' ' || permissive || ' ' || roles::text || ' ' || cmd || ' ' || coalesce(qual, '-') || ' ' || coalesce(with_check, '-') from pg_policies where @KEPT@;
select 'function ' || p.oid::regprocedure::text || ' ' || p.proowner::regrole::text || ' ' || md5(pg_get_functiondef(p.oid)) || ' ' || coalesce((select string_agg(x::text, ' ' order by x::text collate "C") from unnest(p.proacl) x), '-') from pg_proc p join pg_namespace n on n.oid = p.pronamespace cross join lateral (select n.nspname as schemaname) k where @KEPT@ and p.prokind in ('f', 'p');
select 'type ' || t.oid::regtype::text || ' ' || t.typtype::text || ' ' || coalesce((select string_agg(enumlabel, ',' order by enumsortorder) from pg_enum where enumtypid = t.oid), '') from pg_type t join pg_namespace n on n.oid = t.typnamespace cross join lateral (select n.nspname as schemaname) k where @KEPT@ and t.typtype in ('e', 'd');
select 'sequence ' || schemaname || '.' || sequencename || ' ' || coalesce(last_value::text, '-') || ' ' || increment_by from pg_sequences where @KEPT@;
select 'schema ' || schemaname || ' ' || owner || ' ' || rights from (select nspname as schemaname, nspowner::regrole::text as owner, (select string_agg(x::text, ' ' order by x::text collate "C") from unnest(nspacl) x) as rights from pg_namespace) s where @KEPT@;
select 'default rights ' || schemaname || ' ' || who || ' ' || what || ' ' || rights from (select n.nspname as schemaname, defaclrole::regrole::text as who, defaclobjtype::text as what, (select string_agg(x::text, ' ' order by x::text collate "C") from unnest(defaclacl) x) as rights from pg_default_acl d join pg_namespace n on n.oid = defaclnamespace) s where @KEPT@;
select 'comment ' || c.oid::regclass::text || ' ' || d.objsubid::text || ' ' || md5(d.description) from pg_description d join pg_class c on c.oid = d.objoid and d.classoid = 'pg_class'::regclass join pg_namespace n on n.oid = c.relnamespace cross join lateral (select n.nspname as schemaname) k where @KEPT@;
SQL
}
compare() { # [settled]
  local which="(schemaname in ('public', 'supabase_migrations', 'auth', 'storage') or schemaname like 'launch%')" began=$SECONDS
  ask "$which" > "$W/questions"
  old psql -X -q -At -v ON_ERROR_STOP=1 < "$W/questions" > "$W/old" 2> "$W/err" & local asked=$!
  new < "$W/questions" > "$W/new"
  wait $asked || { echo "the live one did not answer:"; tail -3 "$W/err"; exit 8; }
  LC_ALL=C sort -o "$W/old" "$W/old"; LC_ALL=C sort -o "$W/new" "$W/new"
  echo "asked both in $((SECONDS - began)) s: $(cut -d' ' -f1 "$W/old" | sort | uniq -c | awk '{printf "%s %s, ", $1, $2}')"
  echo "rows in all: live $(awk '$1=="rows"{s+=$3} END{print s}' "$W/old"), ours $(awk '$1=="rows"{s+=$3} END{print s}' "$W/new")"
  # the services' own, made by another build of them: tables of features the product does not use, rights of a role on
  # those, indexes for Supabase's own dashboard, and two ways of writing the same view and the same right of an owner
  local known='^[<>] ((column|constraint|index|relation|function|rows) storage[. ].*(iceberg|lifecycle)|relation storage\.(buckets|objects) |index auth .* idx_users_|rows storage\.migrations |relation launch_backup_[0-9]+\.facts |schema launch_backup_[0-9]+ |$)'
  diff "$W/old" "$W/new" | grep '^[<>]' > "$W/apart" || true
  grep -vE "$known" "$W/apart" > "$W/real" || true
  if [ "${1:-}" = settled ]; then
    grep -vE '^([<>] rows auth\.(users|sessions|refresh_tokens|flow_state|mfa_amr_claims|one_time_tokens) |[<>] sequence auth\.refresh_tokens_id_seq |> session )' "$W/real" > "$W/left" || true; mv "$W/left" "$W/real"
  fi
  echo "known differences of the services' own builds: $(grep -cE "$known" "$W/apart" || true)"
  if [ ! -s "$W/real" ]; then echo "ok   everything else is the same: $(wc -l < "$W/old") lines"; [ "${1:-}" = settled ] || date -u +%FT%TZ > "$H/COMPARED"
  else echo "FAIL different in $(wc -l < "$W/real") lines (< live, > ours):"; cut -c1-230 "$W/real" | head -${SHOW:-40}; return 1; fi
}
[ $# -gt 0 ] || { sed -n '2,15s/^# //p' "$0"; exit 2; }
for step in "$@"; do case $step in
  quiet) quiet ;; take) take ;; lay) lay ;; files) files ;; compare) compare ;; settled) compare settled ;;
  forget) rm -rf "$M"; echo "the picture is gone" ;;
  *) echo "no such step" >&2; exit 2 ;;
esac; done
