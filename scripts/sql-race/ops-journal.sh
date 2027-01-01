#!/usr/bin/env bash
# The ops journal's races (migration 0033, ADR-180), on a real Postgres with many sessions.
#
# PGlite, which runs src/test/sql, has one session, so two transactions never interleave there. This boots a throwaway
# Postgres cluster under /tmp, applies the harness's Supabase baseline and every migration, and races the journal's
# doors where the answer depends on its locks and keys, every door called as the role that calls it in production: Rust
# Ops' own (W-223), that of the program that holds the provider's key for a receipt (0061, ADR-249), or the tables'
# owner for a desired state (0036, W-236) and for a move made by hand (0040). A generation retires as the diagram
# retires it, when intake freezes (0039, W-256), a seal counts the commands still open (0041, W-257), the freeze and the seal stand on what the product
# reported (0042, ADR-198), the freeze waits for every start of work allowed before it (0043, ADR-199), a person's word
# at a drain's review lets go of nothing on a server that has moved on (0045, ADR-201), a server's token lets one host
# in (0047, ADR-206), a return called off and the reinstall that wipes its server never pass each other (0048,
# ADR-209), one of a person's word and the provider's answer settles a reinstall nobody answered for (0051, ADR-221),
# and twenty orders at once pass the day's limit no more than one after another would (0061, ADR-249). Nine were seen
# to fail with the allocation locks taken out (W-218, W-256), and BB with the orders' one lock out, when it ordered
# past the limit: C then reserved a second order after an accepted one, E dispatched an order under the generation the
# freeze was retiring, F wrote a desired state under it, O reserved under it, N's twenty failed on the key of the kept
# moves where each answers `stale` (0039), S allowed all twenty starts on a server being handed over, then froze its
# intake over one still on its way (0043), T let go of a post nobody knows on a server the company already managed
# again (0045), U let twenty hosts in by one token (0047), and V reserved the wipe of a server its customer holds
# (0048). P failed under 0039's own trigger: the second hand took a second revision at the stage the first had left. Q
# sealed the server over the open reservation without 0041, and with 0041's count out of the trigger and the door's
# lock out; with only the door's lock out, the trigger refused that seal with its error in place of the door's word. A
# and D answer the same with their door's lock out: the keys on the intents and on the receipts hold them.
#
# Then Rust Ops' own adapter (ADR-188) runs the journal's contract on the same cluster, signed in as `uwu_ops`, through
# its socket and again over TLS, with what only a real database shows: a connection that drops, a lock another session
# holds, eight controllers at once, a certificate another root signed or issued to another name. The cluster's TCP
# address takes `uwu_ops` over TLS only, with a certificate for `localhost` from a root made for this run. Then the
# program itself (`uwu-ops run`, ADR-192) orders a server through a door on 127.0.0.1 with the same journal. Then the
# command client's minute for a whole command (ADR-190, W-234), a test too slow for `npm run runtime:test`. Last, the
# races outside the journal: twenty presses of the create dialog at once under one request key (0037, ADR-194), an
# organization's owners and members against each other and against an account's erasure (0038), and the installs of one
# organization, each decided from the installs it read (0052, W-222). Then two migrations, each and its undo, against a
# transaction somebody left open over a table they change (0054, 0060). And a host that asks while a minute looks for the
# silent ones, with the releases that end while it names them (0060). And the two scripts a person orders the first paid
# server with, and ends it with (`first-server.sh`), from the wish to the gateway's receipt for the order and the end.
#
#   npm run runtime:test:postgres             # needs Postgres 15 or later (initdb, pg_ctl, psql), openssl, node and
#                                             # cargo; as root, the `postgres` user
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

# A root for this run, a certificate it signs for `localhost`, and a second root that signs nothing here. Their keys
# live in $WORK and go with it.
T="$WORK/tls"
mkdir "$T"
CA=(-x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -days 1
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign")
openssl req "${CA[@]}" -keyout "$T/root.key" -out "$T/root.pem" -subj "/CN=uwu-ops test root" 2>/dev/null
openssl req "${CA[@]}" -keyout "$T/other.key" -out "$T/other.pem" -subj "/CN=uwu-ops other root" 2>/dev/null
openssl req -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -keyout "$T/server.key" -out "$T/server.csr" \
  -subj "/CN=localhost" 2>/dev/null
printf 'subjectAltName=DNS:localhost\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\nextendedKeyUsage=serverAuth\n' >"$T/server.ext"
openssl x509 -req -in "$T/server.csr" -CA "$T/root.pem" -CAkey "$T/root.key" -CAcreateserial -days 1 \
  -extfile "$T/server.ext" -out "$T/server.pem" 2>/dev/null
chmod 600 "$T/server.key"
if [ "$(id -u)" = 0 ]; then chown -R postgres "$T"; fi
# Over TCP only `uwu_ops`, on these databases, with TLS and its password, as Supabase asks it; the socket stays as it was
sed -i -e '1i hostssl race,program uwu_ops 127.0.0.1/32 scram-sha-256' -e '1i host all all all reject' "$WORK/data/pg_hba.conf"

PORT=$(node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")
"${AS[@]}" "$BIN/pg_ctl" -D "$WORK/data" -w -l "$WORK/pg.log" start \
  -o "-k $WORK -p $PORT -c listen_addresses=127.0.0.1 -c ssl=on -c ssl_cert_file=$T/server.pem -c ssl_key_file=$T/server.key" \
  >/dev/null

P=(psql -h "$WORK" -p "$PORT" -U postgres -X -q -At -v ON_ERROR_STOP=1)
"${P[@]}" -d postgres -c "create database race"
P+=(-d race)
node -e "const s=require('fs').readFileSync(process.argv[1],'utf8');process.stdout.write(s.match(/const SUPABASE_BASELINE = \`([\s\S]*?)\`/)[1])" \
  "$ROOT/app/src/test/sql/harness.ts" | "${P[@]}" >/dev/null
for f in "$ROOT"/supabase/migrations/0*.sql; do "${P[@]}" -f "$f" >/dev/null 2>&1 || { echo "migration $(basename "$f") failed"; exit 1; }; done

source "$ROOT/scripts/sql-race/first-server.sh"
S="set role service_role;"
O="set role uwu_ops;"
# the one program that holds a provider's key (0061, ADR-249)
H="set role uwu_provider;"
"${P[@]}" -c "insert into auth.users (id, email) values (gen_random_uuid(), 'race@example.com')" >/dev/null
# a database of its own for the two scripts of the first server (CC), which begin where nothing was ordered yet
"${P[@]}" -d postgres -c "create database first template race"
server() {
  local id
  id=$("${P[@]}" -c "$S insert into public.managed_servers (org_id, provider)
    select id, 'ovh' from public.organizations order by created_at limit 1 returning id" | head -1)
  "${P[@]}" -c "$O select public.ops_adopt('$id')" >/dev/null
  echo "$id"
}
# A person's move, from the revision they were shown (0051, ADR-221): the owner's asks, as the tables' owner, since who
# may call `ops_ask` is held by app/src/test/sql/ops-asks.test.ts. Rust Ops' own door makes none of them.
theirs() { echo "reset role; select public.ops_move_by('$1', $2, '$3', '$4', gen_random_uuid())"; }

# The product's report of its part of a handover at a revision (0042, ADR-198), as the tables' owner: the door's one
# caller until the product's own steps are granted it. The freeze and the seal stand on one.
report() {
  "${P[@]}" -c "select public.ops_report(a.server_id, a.org_id, $2, $3) from public.ops_allocations a
    where a.server_id = '$1'" | grep -qx written || { echo "the report of $3 at revision $2 was not written"; exit 1; }
}
# The most the company orders, as the limits' owner writes it (0061): $1 servers, $2 euro cents a month for them all.
limits() {
  "${P[@]}" -c "insert into public.ops_limits (servers, monthly_cents, orders_a_day, orders_a_day_each, ends_a_day, ends_a_day_each,
      wipes_a_day)
    values ($1, $2, 1000, 1000, 1000, 1000, 1000)
    on conflict (only_row) do update set servers = excluded.servers, monthly_cents = excluded.monthly_cents" >/dev/null
}
# The product wants a server, on terms that cost 600 cents a month (0036, 0061), as the wish's owner writes it.
wanted() {
  "${P[@]}" -c "select public.ops_desire(a.server_id, a.org_id, a.generation, 'running', 'contabo', 'V153', 'EU', 600, 'payment-race')
    from public.ops_allocations a where a.server_id = '$1'" | grep -qx written || { echo "the wish for $1 was not written"; exit 1; }
}
# The provider's yes to a command under a reference, on its receipt (0061): what the sender wrote before Rust Ops settles.
taken() {
  "${P[@]}" -c "insert into public.ops_dispatches
      (intent_id, org_id, kind, provider, product, region, monthly_cents, payment, answer, provider_ref, answered_at)
    select i.id, i.org_id, i.kind, o.provider, o.product, o.region, o.cents, o.payment, 'accepted', '$2', now()
      from public.ops_intents i left join (values ('create', 'contabo', 'V153', 'EU', 600, 'payment-race'))
        o (kind, provider, product, region, cents, payment) on o.kind = i.kind
     where i.id = $1" >/dev/null
}
limits 1000 10000000
# A journal of its own for the program (H): one pass of it steps so many of the servers its journal wants and leaves the
# rest to the next, a minute later, and the parts before it leave more wanted than one pass takes.
"${P[@]}" -d postgres -c "create database program template race"
failed=0
expect() { if [ "$2" = "$3" ]; then echo "ok    $1"; else echo "FAIL  $1: expected '$3', got '$2'"; failed=1; fi; }

# A: twenty controllers reserve the same intent at once; one sends it.
s=$(server)
for i in $(seq 1 20); do "${P[@]}" -c "$O select verdict from public.ops_reserve('$s', 1, 'create', 1, 'ops-$i', 60)" >"$WORK/a.$i" & done
wait
expect "A twenty at once, one reserved" "$(cat "$WORK"/a.* | sort | uniq -c | tr -s ' ' | sed 's/^ //' | paste -sd, -)" "1 reserved,19 taken"

# C: a settle 'accepted' holds its transaction open; the next attempt is reserved meanwhile.
s=$(server)
id=$("${P[@]}" -c "$O select intent_id from public.ops_reserve('$s', 1, 'create', 1, 'ops-a', 60)")
taken "$id" ovh-order-1
"${P[@]}" -c "$O begin; select public.ops_settle($id, 1, 'accepted', 'ovh-order-1'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "C attempt 2 during an accepted settle" "$("${P[@]}" -c "$O select verdict from public.ops_reserve('$s', 1, 'create', 2, 'ops-b', 60)")" "done"
wait

# D: a command's receipt (0035, ADR-190), as the program that holds the provider's key asks for it (0061): twenty at once
# for one reserved intent, one dispatches.
s=$(server)
wanted "$s"
"${P[@]}" -c "$O select verdict from public.ops_reserve('$s', 1, 'create', 1, 'ops-e', 60)" >/dev/null
for i in $(seq 1 20); do "${P[@]}" -c "$H select verdict from public.ops_dispatch_once('$s', 1, 'create', 1)" >"$WORK/e.$i" & done
wait
expect "D twenty receipts at once, one dispatch" "$(cat "$WORK"/e.* | sort | uniq -c | tr -s ' ' | sed 's/^ //' | paste -sd, -)" "1 dispatch,19 repeat"

# BB: twenty servers, each wanted and reserved, are ordered at once where five more may be kept (0061, ADR-249), then
# twenty more where the month's cost leaves room for five. The first holds its transaction open while the nineteen
# arrive. Five leave each time: the count is taken under one lock. Without it the nineteen counted without the first,
# and six left or more.
twenty_orders() { # $1 a name for the answers
  local ordered=() i
  for i in $(seq 1 20); do
    ordered+=("$(server)")
    wanted "${ordered[-1]}"
    "${P[@]}" -c "$O select verdict from public.ops_reserve('${ordered[-1]}', 1, 'create', 1, 'ops-bb', 120)" >/dev/null
  done
  "${P[@]}" -c "$H begin; select verdict from public.ops_dispatch_once('${ordered[0]}', 1, 'create', 1); select pg_sleep(1.5); commit;" \
    | grep . >"$WORK/$1.0" &
  sleep 0.4
  for i in $(seq 1 19); do
    "${P[@]}" -c "$H select verdict from public.ops_dispatch_once('${ordered[$i]}', 1, 'create', 1)" >"$WORK/$1.$i" &
  done
  wait
  cat "$WORK/$1".* | sort | uniq -c | tr -s ' ' | sed 's/^ //' | paste -sd, -
}
kept_now=$("${P[@]}" -c "select count(*) from public.ops_dispatches where kind = 'create'")
limits $((kept_now + 5)) 10000000
expect "BB twenty orders at once, five more servers allowed" "$(twenty_orders bb1)" "15 ceiling,5 dispatch"
limits 1000 $(((kept_now + 10) * 600))
expect "BB twenty orders at once, the cost of five more allowed" "$(twenty_orders bb2)" "15 ceiling,5 dispatch"
limits 1000 10000000

# E: intake freezes in a transaction held open, retiring the generation (0039); the receipt of an order under the
# generation before it arrives meanwhile.
s=$(server)
"${P[@]}" -c "$O select verdict from public.ops_reserve('$s', 1, 'create', 1, 'ops-f', 60)" >/dev/null
"${P[@]}" -c "$(theirs $s 0 request_handover handover_requested)" >/dev/null
report "$s" 1 "'intake_frozen', null, null"
"${P[@]}" -c "$O begin; select public.ops_move('$s', 1, 'intake_frozen', 'draining'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "E receipt while intake freezes" "$("${P[@]}" -c "$H select verdict from public.ops_dispatch_once('$s', 1, 'create', 1)")" "stale"
wait

# F: intake freezes in a transaction held open; a desired state under the generation before it arrives meanwhile
# (0036). The door is the owner's alone for now, as this connection is.
s=$(server)
"${P[@]}" -c "$(theirs $s 0 request_handover handover_requested)" >/dev/null
report "$s" 1 "'intake_frozen', null, null"
"${P[@]}" -c "$O begin; select public.ops_move('$s', 1, 'intake_frozen', 'draining'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "F desired state while intake freezes" "$("${P[@]}" -c "select public.ops_desire(s.id, s.org_id, 1, 'running') from public.managed_servers s where s.id = '$s'")" "stale"
wait

# N: a move of one server's authority holds its transaction open; twenty moves from the revision it moved from arrive
# meanwhile (0039, W-220): each is told the server moved, and one move is kept. A move that failed answers nothing (its
# error is in this log), so the answers are counted. Twenty launched at once with none held open overlapped inside the
# door only by chance, and passed with the lock taken out (W-256).
s=$(server)
"${P[@]}" -c "begin; $(theirs $s 0 request_handover handover_requested); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
for i in $(seq 1 20); do "${P[@]}" -c "$(theirs $s 0 request_handover handover_requested)" >"$WORK/n.$i" & done
wait
kept=$("${P[@]}" -c "select count(*) from public.ops_authority_moves where server_id = '$s'")
expect "N twenty moves while one is in flight" "$(cat "$WORK"/n.* | sort | uniq -c | tr -s ' ' | sed 's/^ //' | paste -sd, -), $kept kept" \
  "20 stale, 1 kept"

# O: intake freezes in a transaction held open; a reservation under the generation before it arrives meanwhile, and is
# judged once the freeze is done (the fence of 0033, moved by 0039's door; B raced the same against 0033's own
# advance, which 0040 dropped, W-256).
s=$(server)
"${P[@]}" -c "$(theirs $s 0 request_handover handover_requested)" >/dev/null
report "$s" 1 "'intake_frozen', null, null"
"${P[@]}" -c "$O begin; select public.ops_move('$s', 1, 'intake_frozen', 'draining'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "O reserve while intake freezes" "$("${P[@]}" -c "$O select verdict from public.ops_reserve('$s', 1, 'create', 1, 'ops-o', 60)")" "stale"
wait

# P: the tables' owner moves a server by hand in a transaction held open; a second hand from the stage both read
# arrives meanwhile (0040, W-256). It waits for the first, then is judged against the row the first left: the diagram
# draws no arrow from a stage to itself, so it is refused, and the server stands where the first hand left it.
s=$(server)
hand="update public.ops_allocations set stage = 'handover_requested', revision = revision + 1 where server_id = '$s'"
"${P[@]}" -c "begin; $hand; select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
second=$("${P[@]}" -v VERBOSITY=sqlstate -c "$hand returning 'moved'" 2>&1 || true)
wait
expect "P a second hand while the first moves" \
  "$second, $("${P[@]}" -c "select stage || ' ' || revision from public.ops_allocations where server_id = '$s'")" \
  "ERROR:  23514, handover_requested 1"

# Q: a reservation holds its transaction open on a draining server; a seal from the revision both read arrives meanwhile
# (0041, W-257). It waits for the allocation's lock, then counts the command the reservation left: `unsettled`, and the
# server stays draining.
s=$(server)
"${P[@]}" -c "$(theirs $s 0 request_handover handover_requested)" >/dev/null
report "$s" 1 "'intake_frozen', null, null"
"${P[@]}" -c "$O select public.ops_move('$s', 1, 'intake_frozen', 'draining')" >/dev/null
report "$s" 2 "'drained', 0, 'verified'"
"${P[@]}" -c "$O begin; select verdict from public.ops_reserve('$s', 2, 'create', 1, 'ops-q', 60); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
sealed=$("${P[@]}" -v VERBOSITY=sqlstate -c "$O select public.ops_move('$s', 2, 'drained', 'sealed')" 2>&1 || true)
wait
expect "Q a seal while a command is reserved" \
  "$sealed, $("${P[@]}" -c "select stage from public.ops_allocations where server_id = '$s'")" \
  "unsettled, draining"

# R: the product withdraws its export, from verified to missing, in a transaction held open; a seal from the revision
# both read arrives meanwhile (0042, ADR-198). It waits for the allocation's lock, then reads the withdrawal:
# `unreported`, and the server stays draining. Then the other way: a seal holds its transaction open, and a withdrawal
# from the revision both read waits for it and is told the server moved, so the product knows its word came too late.
s=$(server)
"${P[@]}" -c "$(theirs $s 0 request_handover handover_requested)" >/dev/null
report "$s" 1 "'intake_frozen', null, null"
"${P[@]}" -c "$O select public.ops_move('$s', 1, 'intake_frozen', 'draining')" >/dev/null
report "$s" 2 "'drained', 0, 'verified'"
withdraw="select public.ops_report(a.server_id, a.org_id, 2, 'drained', 0, 'missing') from public.ops_allocations a where a.server_id = '$s'"
"${P[@]}" -c "begin; $withdraw; select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
sealed=$("${P[@]}" -v VERBOSITY=sqlstate -c "$O select public.ops_move('$s', 2, 'drained', 'sealed')" 2>&1 || true)
wait
expect "R a seal while the export is withdrawn" \
  "$sealed, $("${P[@]}" -c "select stage from public.ops_allocations where server_id = '$s'")" \
  "unreported, draining"
report "$s" 2 "'drained', 0, 'verified'"
"${P[@]}" -c "$O begin; select public.ops_move('$s', 2, 'drained', 'sealed'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
late=$("${P[@]}" -v VERBOSITY=sqlstate -c "$withdraw" 2>&1 || true)
wait
expect "R a withdrawal while the server is sealed" \
  "$late, $("${P[@]}" -c "select export from public.ops_reports where server_id = '$s' and revision = 2"), $("${P[@]}" -c "select stage from public.ops_allocations where server_id = '$s'")" \
  "stale, verified, sealed"

# S: the starts of work on a server against its handover (0043, ADR-199), as the product's server calls the door. A
# handover asked for holds its transaction open while twenty starts arrive: each waits for the allocation's lock and is
# held, and none keeps a lease. Then a start holds its transaction open, and two arrive meanwhile: another start, with
# no patience for a lock, is allowed at once; and a handover, which waits, so the report of a frozen intake sees the
# lease the start left and answers `starting`. Last, one start asked for twenty times at once under its one ticket is
# allowed every time and keeps one lease.
starting() { echo "$S select public.ops_start_open($2, s.id, s.org_id, 'run') from public.managed_servers s where s.id = '$1'"; }
s=$(server)
"${P[@]}" -c "begin; $(theirs $s 0 request_handover handover_requested); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
for i in $(seq 1 20); do "${P[@]}" -c "$(starting "$s" 'gen_random_uuid()')" >"$WORK/s.$i" & done
wait
expect "S twenty starts while a handover is asked for" \
  "$(cat "$WORK"/s.* | sort | uniq -c | tr -s ' ' | sed 's/^ //' | paste -sd, -), $("${P[@]}" -c "select count(*) from public.ops_starts where server_id = '$s'") kept" \
  "20 held, 0 kept"
s=$(server)
other=$(node -e "console.log(require('crypto').randomUUID())")
"${P[@]}" -c "begin; $(starting "$s" 'gen_random_uuid()'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "S a start while another is being allowed" \
  "$("${P[@]}" -v VERBOSITY=sqlstate -c "set lock_timeout = '200ms'; $(starting "$s" "'$other'")" 2>&1 || true)" "open"
"${P[@]}" -c "$S select public.ops_start_close('$other', org_id, 'settled') from public.managed_servers where id = '$s'" >/dev/null
"${P[@]}" -c "$(theirs $s 0 request_handover handover_requested)" >/dev/null
expect "S a freeze while a start is on its way" \
  "$("${P[@]}" -c "select public.ops_report(a.server_id, a.org_id, 1, 'intake_frozen', null, null) from public.ops_allocations a where a.server_id = '$s'")" \
  "starting"
wait
s=$(server)
for i in $(seq 1 20); do "${P[@]}" -c "$(starting "$s" "'$other'")" >"$WORK/s2.$i" & done
wait
expect "S one start asked for twenty times at once" \
  "$(cat "$WORK"/s2.* | sort | uniq -c | tr -s ' ' | sed 's/^ //' | paste -sd, -), $("${P[@]}" -c "select count(*) from public.ops_starts where server_id = '$s'") kept" \
  "20 open, 1 kept"

# T: a person's word at a drain's review (0045, ADR-201), as the product's server calls the door. The handover is called
# off in a transaction held open while the word arrives from the revision both read: it waits for the allocation's
# lock and is `stale`, and the post it names is still unknown. Then twenty people say it at once at another server:
# each is heard, one of them is kept, and the post is let go of. Without the lock the first word was written on a
# server the company already managed again, and the post was forgotten.
reviewing() { # $1 the server, brought to its review with one post nobody knows; $2 the post's ticket
  "${P[@]}" -c "$S select public.ops_start_open('$2', s.id, s.org_id, 'publication') from public.managed_servers s where s.id = '$1'" \
    -c "$S select public.ops_start_close('$2', s.org_id, 'unknown') from public.managed_servers s where s.id = '$1'" \
    -c "$(theirs $1 0 request_handover handover_requested)" >/dev/null
  report "$1" 1 "'intake_frozen', null, null"
  "${P[@]}" -c "$O select public.ops_move('$1', 1, 'intake_frozen', 'draining')" >/dev/null
  report "$1" 2 "'drained', 1, 'missing'"
  "${P[@]}" -c "$O select public.ops_move('$1', 2, 'drained', 'needs_review_draining')" >/dev/null
}
word() { echo "$S select public.ops_review(s.id, s.org_id, 3, gen_random_uuid(), array['$2']::uuid[]) from public.managed_servers s where s.id = '$1'"; }
s=$(server)
post=$(node -e "console.log(require('crypto').randomUUID())")
reviewing "$s" "$post"
"${P[@]}" -c "begin; $(theirs $s 3 cancel managed); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "T a person's word while the handover is called off" \
  "$("${P[@]}" -c "$(word "$s" "$post")"), $("${P[@]}" -c "select count(*) from public.ops_starts where server_id = '$s'") unknown" \
  "stale, 1 unknown"
wait
s=$(server)
post=$(node -e "console.log(require('crypto').randomUUID())")
reviewing "$s" "$post"
for i in $(seq 1 20); do "${P[@]}" -c "$(word "$s" "$post")" >"$WORK/t.$i" & done
wait
expect "T twenty people end one review at once" \
  "$(cat "$WORK"/t.* | sort | uniq -c | tr -s ' ' | sed 's/^ //' | paste -sd, -), $("${P[@]}" -c "select count(*) from public.ops_reports where server_id = '$s' and fact = 'reviewed'") kept, $("${P[@]}" -c "select count(*) from public.ops_starts where server_id = '$s'") unknown" \
  "20 written, 1 kept, 0 unknown"

# U: which host speaks as a server's agent (0047, ADR-206), as the product's server calls the door. One host's
# enrollment holds its transaction open; nineteen others bring the same token meanwhile, each with a key of its own:
# each finds it spent, and the first host is the one that stands. Then a handover is asked for in a transaction held
# open and a host brings its token meanwhile: it is not let in on a server that is on its way to its customer. Without
# the lock all twenty were told they were in, and the host was let in after the handover was asked for. Then twenty
# tokens are asked for at once: each is given, and the last alone is left waiting. Last, that token's time runs out: a
# minute that comes while another door is at its server passes it over without waiting, and twenty that come at once
# after that name the server once. A host let in between a minute's read and its write, which an enrollment begun in time
# can be, stays in and is not named: the host is written here without its allocation's lock, so the minute has read the
# token before it changes every time.
bring() { echo "$S select verdict from public.ops_agent_enroll('$1', '$2', '$3')"; }
key() { printf '%064x' "$1"; }
opened() { "${P[@]}" -c "$H select token from public.ops_agent_open('$1', 1, 60)"; }
s=$(server)
token=$(opened "$s")
"${P[@]}" -c "$S begin; select verdict from public.ops_agent_enroll('$s', '$token', '$(key 1)'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
for i in $(seq 2 20); do "${P[@]}" -c "$(bring "$s" "$token" "$(key "$i")")" >"$WORK/u.$i" & done
wait
expect "U nineteen hosts while the token's own is let in" \
  "$(cat "$WORK"/u.* | sort | uniq -c | tr -s ' ' | sed 's/^ //' | paste -sd, -), $("${P[@]}" -c "$S select generation from public.ops_agent_standing('$(key 1)')") stands" \
  "19 spent, 1 stands"
s=$(server)
token=$(opened "$s")
"${P[@]}" -c "begin; $(theirs $s 0 request_handover handover_requested); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "U a host while the handover is asked for" "$("${P[@]}" -c "$(bring "$s" "$token" "$(key 21)")")" "later"
wait
s=$(server)
for i in $(seq 1 20); do opened "$s" >"$WORK/v.$i" & done
wait
expect "U twenty tokens opened at once" \
  "$(cat "$WORK"/v.* | sort -u | grep -c .) opened, $("${P[@]}" -c "select count(*) from public.ops_agents where server_id = '$s' and ended_at is null") waiting" \
  "20 opened, 1 waiting"
ranout="$S select server_id from public.ops_agents_unclaimed() where server_id = '$s'"
"${P[@]}" -c "update public.ops_agents set expires_at = clock_timestamp() where server_id = '$s' and ended_at is null" >/dev/null
"${P[@]}" -c "begin; select 1 from public.ops_allocations where server_id = '$s' for no key update; select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "U a token that ran out while another door is at its server" \
  "$("${P[@]}" -c "set statement_timeout = '500ms'; $ranout" 2>&1 | grep -c .) named, $("${P[@]}" -c "select count(*) from public.ops_agents where server_id = '$s' and ended_at is null") waiting" \
  "0 named, 1 waiting"
wait
for i in $(seq 1 20); do "${P[@]}" -c "$ranout" >"$WORK/w.$i" & done
wait
expect "U twenty minutes at once for a token that ran out" "$(cat "$WORK"/w.* | grep -c .) named" "1 named"
s=$(server)
opened "$s" >/dev/null
"${P[@]}" -c "update public.ops_agents set expires_at = clock_timestamp() where server_id = '$s'" >/dev/null
"${P[@]}" -c "begin; update public.ops_agents set public_key = '$(key 22)', enrolled_at = clock_timestamp() where server_id = '$s'; select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "U a host let in while a minute is ending its token" \
  "$("${P[@]}" -c "$S select server_id from public.ops_agents_unclaimed() where server_id = '$s'" | grep -c .) named, $("${P[@]}" -c "$S select generation from public.ops_agent_standing('$(key 22)')") stands" \
  "0 named, 1 stands"
wait

# V: the reinstall of a server against its owner calling the return off (0048, ADR-209). The call-off holds its
# transaction open while a reservation of the reinstall arrives from the generation both read: it waits for the
# allocation's lock and is `stale`, and the server is its customer's with no command left for it. Then the other way: a
# reservation holds its transaction open and the call-off waits for it, counts it and is `unsettled`. Last, the
# provider's yes is being written while the call-off and a second attempt arrive: the call-off is `sent`, since the
# server is being wiped, and the attempt is `done`. Without the reservation's lock the first left a reinstall reserved
# for a server its customer holds, the second called the return off with that reinstall on its way, and the third
# reserved a second wipe after the first was taken.
returning() { # $1 the server, brought to its owner's approval of its return: generation 3, revision 6
  "${P[@]}" -c "$(theirs $1 0 request_handover handover_requested)" >/dev/null
  report "$1" 1 "'intake_frozen', null, null"
  "${P[@]}" -c "$O select public.ops_move('$1', 1, 'intake_frozen', 'draining')" >/dev/null
  report "$1" 2 "'drained', 0, 'waived'"
  "${P[@]}" -c "$O select public.ops_move('$1', 2, 'drained', 'sealed')" \
    -c "$O select public.ops_move('$1', 3, 'access_revoked', 'customer_setup')" \
    -c "$O select public.ops_move('$1', 4, 'customer_host_verified', 'self_managed')" \
    -c "$(theirs $1 5 approve_restore restore_approved)" >/dev/null
}
calloff() { theirs $1 6 cancel self_managed; }
reinstall() { echo "$O select $3 from public.ops_reserve('$1', 3, 'reinstall', $2, 'ops-v', 60)"; }
standing() {
  "${P[@]}" -c "select a.stage || ', ' || (select count(*) from public.ops_intents i where i.server_id = a.server_id)
    from public.ops_allocations a where a.server_id = '$1'"
}
s=$(server)
returning "$s"
"${P[@]}" -c "begin; $(calloff "$s"); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
reserved=$("${P[@]}" -c "$(reinstall "$s" 1 verdict)")
wait
expect "V a reinstall reserved while the return is called off" "$reserved, $(standing "$s")" "stale, self_managed, 0"
s=$(server)
returning "$s"
"${P[@]}" -c "begin; $(reinstall "$s" 1 verdict); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
off=$("${P[@]}" -v VERBOSITY=sqlstate -c "$(calloff "$s")" 2>&1 || true)
wait
expect "V a return called off while its reinstall is reserved" "$off, $(standing "$s")" "unsettled, restore_approved, 1"
s=$(server)
returning "$s"
id=$("${P[@]}" -c "$(reinstall "$s" 1 intent_id)")
taken "$id" ref-v
"${P[@]}" -c "$O begin; select public.ops_settle($id, 1, 'accepted', 'ref-v'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
"${P[@]}" -v VERBOSITY=sqlstate -c "$(calloff "$s")" >"$WORK/v2.off" 2>&1 &
again=$("${P[@]}" -c "$(reinstall "$s" 2 verdict)")
wait
expect "V a call-off and a second attempt while the provider's yes is written" \
  "$(cat "$WORK/v2.off"), $again, $(standing "$s")" "sent, done, restore_approved, 1"

# W: a person's word on a reinstall nobody answered for against the controller that holds it (0051, ADR-221). The
# controller hears from the provider at last and writes its yes in a transaction held open while the person says it was
# never taken: their word waits for the allocation's lock and finds nothing unknown. Then the other way: the person's
# word holds its transaction open, and the controller's settle waits for it and writes nothing.
unanswered() { # $1 the server, its reinstall sent and its answer lost; the intent's id
  local id
  id=$("${P[@]}" -c "$(reinstall "$1" 1 intent_id)")
  "${P[@]}" -c "$O select public.ops_settle($id, 1, 'unknown', null)" >/dev/null
  echo "$id"
}
never_taken() { echo "$S select public.ops_reinstall_found(a.server_id, a.org_id, 6, gen_random_uuid(), false) from public.ops_allocations a where a.server_id = '$1'"; }
kept() { "${P[@]}" -c "select outcome from public.ops_intents where server_id = '$1'"; }
s=$(server) other=$(server)
returning "$s"
returning "$other"
id=$(unanswered "$s") held=$(unanswered "$other")
taken "$id" ref-w
taken "$held" ref-w2
"${P[@]}" -c "$O begin; select public.ops_settle($id, 1, 'accepted', 'ref-w'); select pg_sleep(1.5); commit;" >/dev/null &
"${P[@]}" -c "begin; $(never_taken "$other"); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
"${P[@]}" -c "$(never_taken "$s")" >"$WORK/w.word" &
late=$("${P[@]}" -c "$O select public.ops_settle($held, 1, 'accepted', 'ref-w2')")
wait
expect "W a person's word while the provider's yes is written" "$(cat "$WORK/w.word"), $(kept "$s")" "settled, accepted"
expect "W the provider's yes while a person says it never was" "$late, $(kept "$other")" "f, refused"

# G: the contract through the adapter. The role signs in only here: in production that is the owner's step (W-219).
# The test process takes the run's root as its system roots too (`SSL_CERT_FILE`, which OpenSSL and native-tls read),
# so a journal that consulted the system's roots would let a certificate through that its own root did not sign. Its
# password is this run's, made here and handed to the tests as a file, as the service manager hands Rust Ops its own;
# the database gets only its SCRAM verifier, as production's will (runtime/ops/deploy/scram-verifier.py, ADR-192).
(umask 077 && openssl rand -hex 24 | tr -d '\n' >"$T/ops.password")
VERIFIER="$(python3 -I "$ROOT/runtime/ops/deploy/scram-verifier.py" <"$T/ops.password")"
printf "alter role uwu_ops login password :'pw';\n" | "${P[@]}" -v pw="$VERIFIER" >/dev/null
export UWU_OPS_TEST_DATABASE="host=$WORK port=$PORT dbname=race"
export UWU_OPS_TEST_TLS_DATABASE="hostaddr=127.0.0.1 port=$PORT dbname=race"
export UWU_OPS_TEST_ROOT="$T/root.pem"
export UWU_OPS_TEST_OTHER_ROOT="$T/other.pem"
export UWU_OPS_TEST_PASSWORD="$T/ops.password"
# two targets: without --no-fail-fast a failure in the first hides the second's results
SSL_CERT_FILE="$T/root.pem" \
  cargo test --locked --no-fail-fast --manifest-path "$ROOT/runtime/Cargo.toml" -p uwu-ops --features race \
  --test postgres_journal --test postgres_faults \
  || failed=1

# G2: the gateway's own adapter (ADR-249), signed in through the socket as `uwu_provider`, which may call its doors and
# nothing else. Then the whole way of an order: Rust Ops' step, its signed request, the gateway's door, gate and record,
# with each side signed in as its own role and a stand-in for the provider alone.
printf 'alter role uwu_provider login;\n' | "${P[@]}" >/dev/null
cargo test --locked --no-fail-fast --manifest-path "$ROOT/runtime/Cargo.toml" -p uwu-provider \
  --test journal --test whole_way -- --ignored \
  || failed=1

# H: the program itself (ADR-192), the built `uwu-ops` signed in over TLS with its password handed as a file, against
# a door on 127.0.0.1. It takes nothing from this environment but what each test hands it.
UWU_OPS_TEST_DATABASE="host=$WORK port=$PORT dbname=program" \
  UWU_OPS_TEST_TLS_DATABASE="hostaddr=127.0.0.1 port=$PORT dbname=program" \
  cargo test --locked --manifest-path "$ROOT/runtime/Cargo.toml" -p uwu-ops --features race,command --test program_e2e \
  || failed=1

# I: a door that reads a command and never answers is given up on at the command's minute, without Postgres.
cargo test --locked --manifest-path "$ROOT/runtime/Cargo.toml" -p uwu-ops --features command --test command -- --ignored \
  || failed=1

# J: twenty presses of the create dialog at once under one request key (0037, ADR-194), as the product's server calls
# provision_org, each with the random address a name with no Latin letter takes: one organization with one owner, and
# every press answered with it. A press that failed answers nothing (its error is in this log), so the answers are
# counted, not only told apart. A claim read before it is written passed the count of organizations alone (W-246).
u=$("${P[@]}" -c "insert into auth.users (id, email) values (gen_random_uuid(), 'presses@example.com') returning id" | head -1)
k=$(node -e "console.log(require('crypto').randomUUID())")
for i in $(seq 1 20); do "${P[@]}" -c "$S select public.provision_org('متجر هشام', 'org-race-$i', '$u', '$k')" >"$WORK/j.$i" & done
wait
answered=$(cat "$WORK"/j.* | wc -l)
distinct=$(cat "$WORK"/j.* | sort -u | wc -l)
made=$("${P[@]}" -c "select count(*) from public.organizations where request_key = '$k'")
owners=$("${P[@]}" -c "select count(*) from public.memberships m join public.organizations o on o.id = m.org_id where o.request_key = '$k'")
expect "J twenty presses at once, one organization" "$answered answered with $distinct, $made made, $owners owner" \
  "20 answered with 1, 1 made, 1 owner"

# K, L and M: an organization's owners and an account's erasure (0038, PRD-61). Each holds a transaction open while
# the other arrives. An organization of three, two owners and a member, made by hand: an account's own organization
# comes from its sign-up.
person() { "${P[@]}" -c "insert into auth.users (id, email) values (gen_random_uuid(), '$1@race.example.com') returning id" | head -1; }
three() {
  local o
  o=$("${P[@]}" -c "insert into public.organizations (name, slug) values ('$1', '$1') returning id" | head -1)
  "${P[@]}" -c "insert into public.memberships (org_id, user_id, role)
    values ('$o', '$2', 'owner'), ('$o', '$3', 'owner'), ('$o', '$4', 'member')" >/dev/null
  echo "$o"
}
owners() { "${P[@]}" -c "select count(*) from public.memberships where org_id = '$1' and role = 'owner'"; }
# The second session's refusal, by the words its error carries; a refusal is not a failure of this script
refused() { { "${P[@]}" -c "$S $1" 2>&1 >/dev/null || true; } | grep -c "$2" || true; }

# K: the two owners leave at once. Each counted the other as staying, so both left, and the organization kept its member
# and no owner; the guard now takes the organization's lock, and the second counts after the first is done.
a=$(person k-a) b=$(person k-b) c=$(person k-c)
o=$(three org-race-k "$a" "$b" "$c")
"${P[@]}" -c "$S begin; delete from public.memberships where org_id = '$o' and user_id = '$a'; select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
second=$(refused "delete from public.memberships where org_id = '$o' and user_id = '$b'" "at least one owner")
wait
expect "K two owners leave at once" "$second refused, $(owners "$o") owner" "1 refused, 1 owner"

# L: one owner leaves while the other's account is erased. The erasure planned to leave the organization to the owner
# who was leaving, and left it with none; it now waits on the guard's lock and reads its plan after.
a=$(person l-a) b=$(person l-b) c=$(person l-c)
o=$(three org-race-l "$a" "$b" "$c")
"${P[@]}" -c "$S begin; delete from public.memberships where org_id = '$o' and user_id = '$b'; select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
own=$("${P[@]}" -c "select org_id from public.profiles where user_id = '$a'")
second=$(refused "select public.erase_account('$a', array['$own']::uuid[])" "last owner of 1 organization")
wait
expect "L an owner leaves while the other's account is erased" "$second refused, $(owners "$o") owner" "1 refused, 1 owner"

# M: a member joins an account's organization while the account is erased. The erasure planned the organization as the
# account's alone and took the new member with it; it now locks the account's organizations before it reads its plan.
a=$(person m-a) c=$(person m-c)
own=$("${P[@]}" -c "select org_id from public.profiles where user_id = '$a'")
"${P[@]}" -c "$S begin; insert into public.memberships (org_id, user_id, role) values ('$own', '$c', 'member'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
second=$(refused "select public.erase_account('$a', array['$own']::uuid[])" "last owner of 1 organization")
wait
expect "M a member joins while the account is erased" "$second refused, $("${P[@]}" -c "select count(*) from public.memberships where org_id = '$own'") members" \
  "1 refused, 2 members"

# X: the installs of one organization (0052, W-222), as the product's server calls the doors. One install holds its
# transaction open while nineteen others, each decided from the same empty installs, arrive for the units it takes: each
# is told the installs moved, and one stands. Then a removal holds its transaction open while an install decided before
# it arrives, which is `stale` too. Without the organization's lock the nineteen failed on the key of the version, and
# so did the install, where each answers `stale`: the key alone held the units, and the caller had no word to try again on.
o=$("${P[@]}" -c "insert into public.organizations (name, slug) values ('installs', 'org-race-x') returning id" | head -1)
"${P[@]}" -c "$S insert into public.grant_events (org_id, key, grant_id, kind, body)
  values ('$o', 'race-x', 'grant-x', 'granted', '{\"source\": \"test\"}')" >/dev/null
first=$(node -e "console.log(require('crypto').randomUUID())")
install() { echo "select public.product_install('$1', '$o', $2, 'daily-report', 'grant-x', 'medium', 3)"; }
"${P[@]}" -c "$S begin; $(install "$first" 0); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
for i in $(seq 1 19); do
  "${P[@]}" -c "$S $(install "$(node -e "console.log(require('crypto').randomUUID())")" 0)" >"$WORK/x.$i" &
done
wait
expect "X nineteen installs while the first takes the units" \
  "$(cat "$WORK"/x.* | sort | uniq -c | tr -s ' ' | sed 's/^ //' | paste -sd, -), $("${P[@]}" -c "select count(*) from public.product_installs where org_id = '$o'") kept" \
  "19 stale, 1 kept"
"${P[@]}" -c "$S begin; select public.product_uninstall('$o', '$first'); select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
late=$("${P[@]}" -v VERBOSITY=sqlstate -c "$S $(install "$(node -e "console.log(require('crypto').randomUUID())")" 1)" 2>&1 || true)
wait
expect "X an install decided before a removal" "$late" "stale"

# Y: twenty releases issued for one server at once (0053, W-221), as Rust Ops takes their numbers. The first holds its
# transaction open while nineteen others arrive: each waits for it, and each is given a number of its own. Without the
# allocation's lock the nineteen read the same last number and failed on its key, where each has a release to sign.
s=$(server)
reserve="$O select verdict || ' ' || sequence from public.ops_release_reserve('$s', 1)"
"${P[@]}" -c "begin; $reserve; select pg_sleep(1.5); commit;" >"$WORK/y.0" &
sleep 0.4
for i in $(seq 1 19); do "${P[@]}" -c "$reserve" >"$WORK/y.$i" 2>&1 & done
wait
expect "Y twenty releases issued at once" \
  "$(cat "$WORK"/y.* | grep -c '^reserved ') reserved, $(cat "$WORK"/y.* | grep '^reserved ' | sort -u | wc -l) numbers, $("${P[@]}" -c "select max(sequence) from public.ops_releases where server_id = '$s'") the last" \
  "20 reserved, 20 numbers, 20 the last"

# Z: a migration, and its undo, against a transaction somebody left open over a table they change (0054, 0060), each of
# the four alone. Whoever asks for that table after it waits behind it, a host's ask among them, so it gives up soon and
# leaves nothing half done. An undo is its header's, sent a statement at a time as psql sends a file. Without its limit
# each waited for as long as the transaction stood, and the ask with it.
beside_a_transaction() { # $1 the file; whether it gave up, and what a host that asked behind it was offered
  local asked
  "${P[@]}" -c "begin; select count(*) from public.ops_releases; select pg_sleep(9); commit;" >/dev/null &
  sleep 0.4
  "${P[@]}" -v VERBOSITY=sqlstate -f "$1" >"$WORK/z" 2>&1 &
  sleep 0.4
  asked=$("${P[@]}" -c "$S set statement_timeout = '7s'; select count(*) from public.ops_release_newest('$(key 26)')" 2>&1 || true)
  wait
  echo "$(grep -c 55P03 "$WORK/z") gave up, $asked offered"
}
for m in 0054_ops_releases_refused 0060_ops_silent_hosts; do
  M="$ROOT/supabase/migrations/$m.sql"
  sed -n '/^-- Undo/,/^-- ==/s/^--   //p' "$M" >"$WORK/undo.sql"
  for f in "$M" "$WORK/undo.sql"; do
    expect "Z $m: $(basename "$f") while a transaction holds its table" "$(beside_a_transaction "$f")" "1 gave up, 0 offered"
  done
done
doors="'ops_release_refuse', 'ops_release_put_off', 'ops_release_unheard', 'ops_release_keep_over_work',
  'ops_agent_asked', 'ops_agents_silent', 'ops_releases_unended'"
expect "Z every door of theirs after that" "$("${P[@]}" -c "select count(*) from pg_proc where proname in ($doors)") stand" "7 stand"

# AA: what only a host's silence tells (0060), as the product's server asks for it. A host asks while another transaction
# holds its row: it is answered at once, and a minute that comes then passes that host over and names the silent one
# beside it. Waiting for the row, the host had no answer, and no server's silence was told, for as long as it was held.
# Twenty minutes at once then name the first host once. Last, of four releases that never ended a minute names one. A
# door is at the server of the second, which is left for the next minute. The third ends, and another minute tells of the
# fourth, between this one's read and its write: both are written here without their allocation's lock, so the minute has
# read them before they change every time.
silent() { # $1 the key of a host let in seven hours ago that never asked; its server
  local s
  s=$(server)
  "${P[@]}" -c "$(bring "$s" "$(opened "$s")" "$1")" >/dev/null
  "${P[@]}" -c "update public.ops_agents set enrolled_at = clock_timestamp() - interval '7 hours' where server_id = '$s'" >/dev/null
  echo "$s"
}
unended() { # $1 the key of a host that was given a release 25 hours ago, and asked since; its server
  local s
  s=$(silent "$1")
  "${P[@]}" -c "insert into public.ops_releases (server_id, org_id, sequence, generation, manifest, signature, artifact, kept_at)
    select server_id, org_id, 1, 1, concat_ws(E'\n', 'uwu-release 1', 'release late', 'target ' || server_id, 'generation 1',
      'sequence 1', 'expires 1', 'digest ' || encode(sha256('stack'), 'hex')), repeat('0', 128), 'stack', clock_timestamp() - interval '25 hours'
      from public.ops_allocations where server_id = '$s'" >/dev/null
  "${P[@]}" -c "$S select generation from public.ops_agent_standing('$1')" >/dev/null
  echo "$s"
}
soon="$S set statement_timeout = '500ms';"
looks="select server_id from public.ops_agents_silent(6)"
s=$(silent "$(key 27)") other=$(silent "$(key 28)")
"${P[@]}" -c "begin; select 1 from public.ops_agents where server_id = '$s' for no key update; select pg_sleep(3); commit;" >/dev/null &
sleep 0.4
expect "AA a host that asks while its row is held, and the minute beside it" \
  "$("${P[@]}" -c "$soon select generation from public.ops_agent_standing('$(key 27)')" 2>&1) stands, $("${P[@]}" -c "$soon $looks" 2>&1) named" \
  "1 stands, $other named"
wait
for i in $(seq 1 20); do "${P[@]}" -c "$S $looks" >"$WORK/aa.$i" & done
wait
expect "AA twenty minutes at once for a host gone silent" "$(cat "$WORK"/aa.* | paste -sd, -) named" "$s named"
other=$(unended "$(key 29)") busy=$(unended "$(key 30)") s=$(unended "$(key 31)") told=$(unended "$(key 32)")
"${P[@]}" -c "begin; select 1 from public.ops_allocations where server_id = '$busy' for no key update;
  update public.ops_releases set ended = 'healthy', reported_at = clock_timestamp() where server_id = '$s';
  update public.ops_releases set told_at = clock_timestamp() where server_id = '$told'; select pg_sleep(1.5); commit;" >/dev/null &
sleep 0.4
expect "AA one release of four is a minute's to name" \
  "$("${P[@]}" -c "$S select server_id from public.ops_releases_unended(24)" | paste -sd, -) named" "$other named"
wait

# CC: the two scripts a person runs for the first paid server, in a database where nothing was ordered yet.
first_server

exit "$failed"
