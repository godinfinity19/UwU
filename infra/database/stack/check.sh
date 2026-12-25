#!/usr/bin/env bash
# Is what install.sh put up sound? Works through the gateway with the keys the product would hold, as made-up people, and
# leaves nothing: its table, its people and its bucket are gone at the end. Refused once a file LIVE lies beside it.
# Ends with 1 if anything at all was not as it should be.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib.sh"
[ ! -e "$H/LIVE" ] || { echo "this serves the product: no made-up people in it" >&2; exit 9; }
load
W=$(mktemp -d) BAD=0 GATE=http://$(gateway):8000 OUTER=http://$(gateway):8001
sql() { docker exec -i "$STACK-db-1" psql -U postgres -d postgres -X -q -At -v ON_ERROR_STOP=1 "$@"; }
redis() { docker exec "$STACK-redis-1" redis-cli --no-auth-warning --user uwu --pass "$REDIS_PASSWORD" "$@" 2>&1; }
clean() { sql -c 'drop table if exists public.proof_notes' -c "delete from auth.users where email like '%@proof.invalid'" >/dev/null || true; rm -rf "$W"; }
# a new person comes with an organization there, and its last owner may not leave: made-up ones could not be taken out again
[ "$(sql -c "select to_regclass('public.organizations') is null")" = t ] || { echo "the product's tables are in: check an empty stack, and these with the product's own tests" >&2; rm -rf "$W"; exit 9; }
trap clean EXIT
sql -c 'drop table if exists public.proof_notes' -c "delete from auth.users where email like '%@proof.invalid'" 2>/dev/null  # of a run that was cut short
is() { # <what> <wanted> <got>
  if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1 (wanted '$2', got '${3:0:60}')"; BAD=1; fi
}
code() { curl -s -m 5 -o /dev/null -w '%{http_code}' "$@" || true; }

echo "== shut in"
is "the outer door is shut to one without its key" 403 "$(code "$OUTER/rest/v1/")"
is "and to a wrong key, whatever else it holds" 403 "$(code -H 'x-uwu-door: wrong' -H "apikey: $SERVICE_ROLE_KEY" "$OUTER/rest/v1/")"
OUTSIDE=$(docker inspect "$STACK-gateway-1" --format '{{(index .NetworkSettings.Networks "'"$NETS"'_door").IPAddress}}')
is "the doors without a key give the outer network no answer" "000 000" "$(code "http://$OUTSIDE:8000/healthz") $(code "http://$OUTSIDE:8002/confirmation.html")"
is "it opens for its own key" ok "$(printf 'header = "x-uwu-door: %s"' "$DOOR_KEY" | curl -s -m 5 -K - "$OUTER/healthz")"
is "no port is open on the host" 0 "$(docker ps --filter "label=com.docker.compose.project=$STACK" --format '{{.Ports}}' | grep -c -- '->' || true)"
is "its networks have no way out" "true true" "$(docker network inspect "${NETS}_data" "${NETS}_door" --format '{{.Internal}}' | paste -sd' ')"
is "asked from inside, there is none" shut "$(docker exec "$STACK-storage-1" sh -c 'wget -q -T 4 -O /dev/null https://1.1.1.1 2>/dev/null && echo open || echo shut')"
sql <<'SQL'
create table public.proof_notes (id bigint generated always as identity primary key, owner uuid not null default auth.uid(), body text not null);
alter table public.proof_notes enable row level security;
create policy mine on public.proof_notes for all to authenticated using (owner = auth.uid()) with check (owner = auth.uid());
grant select, insert, delete on public.proof_notes to authenticated, service_role;
notify pgrst, 'reload schema';
SQL
sleep 1
GATE=$GATE NOTE=$W/token python3 -I - <<'PY'
import json, os, secrets, statistics, sys, time, urllib.error, urllib.request
GATE, ANON, SERVICE = os.environ['GATE'], os.environ['ANON_KEY'], os.environ['SERVICE_ROLE_KEY']
bad = 0
def check(ok, what):
    global bad; bad += not ok; print('ok  ' if ok else 'FAIL', what, flush=True)
def call(method, path, body=None, key=ANON, token=None, raw=None, kind='application/json', extra=None):
    data = raw if raw is not None else None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(GATE + path, data=data, method=method, headers={'apikey': key, 'authorization': f'Bearer {token or key}', 'content-type': kind, **(extra or {})})
    try:
        with urllib.request.urlopen(request, timeout=20) as a: held = a.read(); return a.status, held
    except urllib.error.HTTPError as e: return e.code, e.read()
j = lambda answer: json.loads(answer[1] or b'null')
print('== sign-in and rows')
people = []
for name in ('one', 'two'):
    word = secrets.token_urlsafe(18)
    made = call('POST', '/auth/v1/admin/users', {'email': f'{name}@proof.invalid', 'password': word, 'email_confirm': True}, key=SERVICE)
    signed = call('POST', '/auth/v1/token?grant_type=password', {'email': f'{name}@proof.invalid', 'password': word})
    check(made[0] == 200 and signed[0] == 200, f'person {name} is made and signs in ({made[0]}, {signed[0]})')
    people.append((j(made)['id'], j(signed)['access_token']))
check(call('POST', '/auth/v1/token?grant_type=password', {'email': 'one@proof.invalid', 'password': 'wrong'})[0] == 400, 'a wrong password is refused')
check(call('POST', '/auth/v1/admin/users', {'email': 'x@proof.invalid', 'password': 'x' * 12})[0] in (401, 403), 'the public key can not make people')
for _, token in people: call('POST', '/rest/v1/proof_notes', {'body': 'hers'}, token=token)
mine = j(call('GET', '/rest/v1/proof_notes?select=owner', token=people[0][1]))
check([row['owner'] for row in mine] == [people[0][0]], 'each person reads their own row alone')
check(call('POST', '/rest/v1/proof_notes', {'body': 'x', 'owner': people[1][0]}, token=people[0][1])[0] == 403, 'and can not write as the other')
check(j(call('GET', '/rest/v1/proof_notes')) == [] or call('GET', '/rest/v1/proof_notes')[0] in (401, 403), 'nobody signed out reads any')
check(len(j(call('GET', '/rest/v1/proof_notes', key=SERVICE))) == 2, "the server's key reads both")
check(call('GET', '/rest/v1/proof_notes', token=people[0][1][:-6] + 'AAAAAA')[0] == 401, 'a token with a changed signature is refused')
took = []
for _ in range(200):
    t = time.perf_counter(); call('GET', '/rest/v1/proof_notes?select=id', token=people[0][1]); took.append((time.perf_counter() - t) * 1000)
print(f'     200 reads one after another: middle {statistics.median(took):.1f} ms, slowest twentieth {sorted(took)[190]:.1f} ms')
print('== files')
sound = secrets.token_bytes(3_000_000)
check(call('POST', '/storage/v1/bucket', {'id': 'proof', 'name': 'proof', 'public': False}, key=SERVICE)[0] == 200, 'a private bucket is made')
check(call('POST', '/storage/v1/object/proof/a.bin', raw=sound, kind='application/octet-stream', key=SERVICE)[0] == 200, 'a file goes in')
check(call('GET', '/storage/v1/object/proof/a.bin', key=SERVICE)[1] == sound, 'and comes back the same, byte for byte')
check(call('GET', '/storage/v1/object/proof/a.bin')[0] in (400, 401, 403, 404), 'not for one without the right')
check(call('DELETE', '/storage/v1/object/proof', {'prefixes': ['a.bin']}, key=SERVICE)[0] == 200 and call('DELETE', '/storage/v1/bucket/proof', key=SERVICE)[0] == 200, 'both are taken away')
open(os.environ['NOTE'], 'w').write(people[0][1])
sys.exit(1 if bad else 0)
PY
echo "== the database killed, and back"
docker kill "$STACK-db-1" >/dev/null; docker start "$STACK-db-1" >/dev/null; began=$SECONDS rows=0
for _ in $(seq 1 60); do
  rows=$(curl -s -m 5 -H "apikey: $ANON_KEY" -H "authorization: Bearer $(cat "$W/token")" "$GATE/rest/v1/proof_notes?select=id" | grep -o '"id"' | wc -l) || true
  [ "$rows" = 1 ] && break; sleep 1
done
is "her row is read again after $((SECONDS - began)) s, through a data API nobody restarted" 1 "$rows"

echo "== redis"
is "nothing without a password" yes "$(docker exec "$STACK-redis-1" redis-cli get uwu:x 2>&1 | grep -q NOAUTH && echo yes)"
is "a short-lived answer is kept" OK "$(redis set uwu:proof 1 EX 30)"
is "and read" 1 "$(redis get uwu:proof)"
is "not outside our own prefix" yes "$(redis set other:x 1 | grep -q NOPERM && echo yes)"
is "no command over the server itself" 3 "$( (redis config get '*'; redis flushall; redis keys '*') | grep -c NOPERM || true)"
docker exec -e P="$REDIS_PASSWORD" "$STACK-redis-1" sh -c 'i=0; while [ $i -lt 40 ]; do head -c 5000000 /dev/zero | redis-cli --no-auth-warning --user uwu --pass "$P" -x set uwu:fill:$i >/dev/null; i=$((i+1)); done'
is "200 MB pushed into 128: it stayed up" running0 "$(docker inspect -f '{{.State.Status}}{{.RestartCount}}' "$STACK-redis-1")"
is "and dropped the oldest" "" "$(redis get uwu:fill:0 | head -c 5 | tr -d '\0')"
i=0; while [ $i -lt 40 ]; do redis del uwu:fill:$i >/dev/null; i=$((i + 1)); done; redis del uwu:proof >/dev/null

clean; trap - EXIT
is "nothing of it is left behind" 0 "$(sql -c "select (select count(*) from auth.users where email like '%@proof.invalid') + (select count(*) from storage.buckets where id = 'proof') + (select count(*) from pg_tables where tablename = 'proof_notes')")"
exit $BAD
