#!/usr/bin/env bash
# Puts the stack up, or brings it to what these files say. Safe to run again: the secrets are made once and kept.
set -euo pipefail
umask 077
. "$(dirname "$0")/lib.sh"
[ -s "$H/settings.env" ] || { echo "settings.env is missing: copy settings.env.example and fill it in" >&2; exit 2; }
# refused before anything is changed: a button that fails for everybody, or a word the sign-in service does not start on
(
  . "$H/settings.env"
  case ${GOOGLE_SIGN_IN:-false} in
    false) ;;
    true) [ -n "${GOOGLE_CLIENT_ID:-}" ] || { echo "GOOGLE_SIGN_IN is true and GOOGLE_CLIENT_ID is empty: set the client id, or GOOGLE_SIGN_IN=false" >&2; exit 2; } ;;
    *) echo "GOOGLE_SIGN_IN must be true or false, in settings.env" >&2; exit 2 ;;
  esac
)

if [ ! -s "$H/secrets.env" ]; then
  python3 -I - > "$H/secrets.env" <<'MAKE'
import base64, hashlib, hmac, json, secrets, time

def part(value):
    return base64.urlsafe_b64encode(value).rstrip(b'=').decode()

def key(role):
    now = int(time.time())
    claims = {'role': role, 'iss': 'uwumat9', 'iat': now, 'exp': now + 5 * 365 * 86400}
    body = '.'.join(part(json.dumps(one, separators=(',', ':')).encode()) for one in ({'alg': 'HS256', 'typ': 'JWT'}, claims))
    return f"{body}.{part(hmac.new(jwt_secret.encode(), body.encode(), hashlib.sha256).digest())}"

jwt_secret = secrets.token_hex(32)
for name in ('POSTGRES', 'AUTHENTICATOR', 'AUTH_ADMIN', 'STORAGE_ADMIN', 'REDIS'):
    print(f'{name}_PASSWORD={secrets.token_hex(24)}')
print(f"JWT_SECRET={jwt_secret}\nANON_KEY={key('anon')}\nSERVICE_ROLE_KEY={key('service_role')}\nDOOR_KEY={secrets.token_hex(32)}")
MAKE
  echo "secrets made: $(cut -d= -f1 "$H/secrets.env" | paste -sd' ')"
fi
load
MAIL_PASSWORD=$(held SUPPORT_MAIL_PASSWORD); export MAIL_PASSWORD

# one signing key, ours; every service believes it and the old public ones
eval "$(OLD_PUBLIC_KEYS=${OLD_PUBLIC_KEYS:-[]} python3 -I - <<'KEYS'
import base64, json, os, shlex
ours = {'kty': 'oct', 'kid': 'ours', 'alg': 'HS256', 'k': base64.urlsafe_b64encode(os.environ['JWT_SECRET'].encode()).rstrip(b'=').decode()}
old = [{name: key[name] for name in ('kty', 'kid', 'alg', 'crv', 'x', 'y', 'n', 'e') if name in key} | {'key_ops': ['verify']} for key in json.loads(os.environ['OLD_PUBLIC_KEYS'])]
print('export JWT_KEYS=' + shlex.quote(json.dumps([ours | {'key_ops': ['sign', 'verify']}, *old])))
print('export JWT_JWKS=' + shlex.quote(json.dumps({'keys': [ours, *old]})))
KEYS
)"

# Redis holds derived, short-lived answers alone: one user, our prefix, no power over the server
printf 'user default off\nuser health on nopass resetkeys resetchannels -@all +ping\nuser uwu on #%s ~uwu:* resetchannels -@all +@read +@write +@connection +@transaction +ttl +pttl +expire +exists -@dangerous -@admin -keys\n' \
  "$(printf '%s' "$REDIS_PASSWORD" | sha256sum | cut -d' ' -f1)" > "$H/start/users.acl"
# the services read these as their own users
chmod 0755 "$H/start" "$H/mail"; find "$H/start" "$H/mail" -type f -exec chmod 0644 {} +

# who comes as far as the database's socket is settled here: root and one group. The folder is root's, and the socket stands
# one further in, the one place the database's own user may write. A program with both numbers of that user, its own and its
# group's, is the exception, since the kernel takes the two for one: a user of the machine that has them is named here.
SOCKET_GROUP=uwu-data-socket
getent group "$SOCKET_GROUP" > /dev/null || groupadd --system "$SOCKET_GROUP"
install -d -o root -g "$SOCKET_GROUP" -m 0750 "$SOCKET_FOLDER"
install -d -m 0755 "$SOCKET_FOLDER/inner"
DATABASE_IMAGE=$(sed -n 's/^ *image: \(supabase\/postgres.*\)/\1/p' "$H/compose.yaml")
ITS_OWN=$(docker run --rm --network none --entrypoint getent "$DATABASE_IMAGE" passwd postgres)
IFS=: read -r _ _ ITS_USER ITS_GROUP _ <<< "$ITS_OWN"
chown "$ITS_USER" "$SOCKET_FOLDER/inner"
getent passwd | awk -F: -v user="$ITS_USER" -v group="$ITS_GROUP" \
  '$3 == user && $4 == group { print "warning: " $1 " has both numbers of the database'"'"'s own user (" user ":" group "): give it others" }' >&2
quietly() { local said; said=$("$@" 2>&1) || { printf '%s\n' "$said" | tail -5 >&2; return 1; }; }
quietly compose config --quiet
quietly compose pull
up() { quietly compose up -d --wait --wait-timeout 120 --remove-orphans "$@"; }
# a database that was down until now is still called unhealthy for a few seconds after it starts, and the rest gives up at once
up db || { echo "once more, in 15 s" >&2; sleep 15; up db; }
# whoever speaks to it names the folder alone; a socket that stood there before gives way
ln -sfn inner/.s.PGSQL.5432 "$SOCKET_FOLDER/.s.PGSQL.5432"
# the first start of an empty volume leaves statement logging off, for the passwords it writes (start/99-roles.sql)
quietly docker exec "$STACK-db-1" psql -U supabase_admin -h /var/run/postgresql -d postgres -q -c 'alter database postgres reset log_statement'
up || { echo "once more, in 15 s" >&2; sleep 15; up; }
docker ps --filter "label=com.docker.compose.project=$STACK" --format '{{.Names}} | {{.Status}}'
