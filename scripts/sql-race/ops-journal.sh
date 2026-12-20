#!/usr/bin/env bash
# The ops journal's races (migration 0033, ADR-180), on a real Postgres with many sessions.
#
# PGlite, which runs src/test/sql, has one session, so two transactions never interleave there. This boots a
# throwaway Postgres cluster under /tmp, applies the harness's Supabase baseline and every migration, and runs three
# races whose answers depend on the journal's locks, every door called as Rust Ops' own role (W-223). Each was seen
# to fail with the allocation locks taken out (W-218): B then reserved under a dead generation and C reserved a second
# order after an accepted one.
#
# Then Rust Ops' own adapter (ADR-188) runs the journal's contract on the same cluster, signed in as `uwu_ops`, with
# what only a real database shows: a connection that drops, a lock another session holds, eight controllers at once.
#
#   npm run runtime:test:postgres             # needs Postgres 14 or later (initdb, pg_ctl, psql) and cargo; as root, the
#                                             # `postgres` user
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="${PG_BIN:-$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1)}"
[ -x "$BIN/initdb" ] || { echo "no Postgres found (set PG_BIN to the folder holding initdb)"; exit 2; }

WORK="$(mktemp -d /tmp/ops-race.XXXXXX)"
AS=()
if [ "$(id -u)" = 0 ]; then chown postgres "$WORK"; AS=(runuser -u postgres --); fi
stop() { "${AS[@]}" "$BIN/pg_ctl" -D "$WORK/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$WORK"; }
trap stop EXIT

# UTF-8 as Supabase's databases are: under the default SQL_ASCII a length check counts bytes, not letters.
"${AS[@]}" "$BIN/initdb" -D "$WORK/data" -A trust -U postgres -E UTF8 --no-locale >/dev/null
"${AS[@]}" "$BIN/pg_ctl" -D "$WORK/data" -w -o "-k $WORK -c listen_addresses=''" -l "$WORK/pg.log" start >/dev/null

P=(psql -h "$WORK" -U postgres -X -q -At -v ON_ERROR_STOP=1)
"${P[@]}" -d postgres -c "create database race"
P+=(-d race)
node -e "const s=require('fs').readFileSync(process.argv[1],'utf8');process.stdout.write(s.match(/const SUPABASE_BASELINE = \`([\s\S]*?)\`/)[1])" \
  "$ROOT/app/src/test/sql/harness.ts" | "${P[@]}" >/dev/null
for f in "$ROOT"/supabase/migrations/0*.sql; do "${P[@]}" -f "$f" >/dev/null 2>&1 || { echo "migration $(basename "$f") failed"; exit 1; }; done

S="set role service_role;"
O="set role uwu_ops;"
"${P[@]}" -c "insert into auth.users (id, email) values (gen_random_uuid(), 'race@example.com')" >/dev/null
server() {
  local id
  id=$("${P[@]}" -c "$S insert into public.managed_servers (org_id, provider)
    select id, 'ovh' from public.organizations order by created_at limit 1 returning id" | head -1)
  "${P[@]}" -c "$O select public.ops_adopt('$id')" >/dev/null
  echo "$id"
}
failed=0
expect() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: expected '$3', got '$2'"; failed=1; fi; }

# A: twenty controllers reserve the same intent at once; one sends it.
s=$(server)
for i in $(seq 1 20); do "${P[@]}" -c "$O select verdict from public.ops_reserve('$s', 1, 'create', 1, 'ops-$i', 60)" >"$WORK/a.$i" & done
wait
expect "A twenty at once, one reserved" "$(cat "$WORK"/a.* | sort | uniq -c | tr -s ' ' | sed 's/^ //' | paste -sd, -)" "1 reserved,19 taken"

# B: an advance holds its transaction open; a reservation under the old generation arrives meanwhile.
s=$(server)
"${P[@]}" -c "$O begin; select public.ops_advance('$s', 1); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "B reserve during an advance" "$("${P[@]}" -c "$O select verdict from public.ops_reserve('$s', 1, 'create', 1, 'ops-b', 60)")" "stale"
wait

# C: a settle 'accepted' holds its transaction open; the next attempt is reserved meanwhile.
s=$(server)
id=$("${P[@]}" -c "$O select intent_id from public.ops_reserve('$s', 1, 'create', 1, 'ops-a', 60)")
"${P[@]}" -c "$O begin; select public.ops_settle($id, 1, 'accepted', 'ovh-order-1'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "C attempt 2 during an accepted settle" "$("${P[@]}" -c "$O select verdict from public.ops_reserve('$s', 1, 'create', 2, 'ops-b', 60)")" "done"
wait

# D: the contract through the adapter. The role signs in only here: in production that is the owner's step (W-219).
"${P[@]}" -c "alter role uwu_ops login" >/dev/null
UWU_OPS_TEST_DATABASE="host=$WORK dbname=race" \
  cargo test --locked --manifest-path "$ROOT/runtime/Cargo.toml" -p uwu-ops --features postgres --test postgres_journal \
  || failed=1

exit "$failed"
