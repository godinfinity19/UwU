#!/usr/bin/env bash
# Gives Vault Runtime on this server its own credential with the company, and one right to call one function, without
# anybody seeing the credential: it is made here, the database is given its digest alone, and it goes straight into the
# program's own installer. The organization is the one that connected the engine at the address given.
#
#   sudo ./consumer.sh issue <the engine's address, https://host> <the runtime folder>
#   sudo ./consumer.sh revoke <the consumer's id>      the way back: the rows stay and the credential stops working
#
# Defaults, each of which may be given: UWU_COMPANY (https://dashboard.uwumat9.com), UWU_CALLS (300), UWU_DAYS (90),
# UWU_DATABASE (uwu-data-db-1), and what the installer itself reads (UWU_VAULT_HOME ...).
set -euo pipefail
umask 077

COMPANY=${UWU_COMPANY:-https://dashboard.uwumat9.com}
CALLS=${UWU_CALLS:-300}
DAYS=${UWU_DAYS:-90}
DATABASE=${UWU_DATABASE:-uwu-data-db-1}
FUNCTION=vault://media/analyze
UUID='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

stop() { echo "stopped: $1" >&2; exit 1; }
database() { # standard input is SQL; its bare answers come back
  docker exec -i "$DATABASE" psql -U postgres -h /var/run/postgresql -d postgres -X -q -A -t -v ON_ERROR_STOP=1 -f -
}
new_id() { cat /proc/sys/kernel/random/uuid; }

organization_of() { # <address>: "<organization>|<person>", one line for each connection there
  database <<SQL
select e.org_id, coalesce(e.created_by, (select m.user_id from public.memberships m
                                          where m.org_id = e.org_id and m.role = 'owner' order by m.created_at limit 1))
  from public.engine_connections e where e.engine = 'n8n' and rtrim(e.base_url, '/') = '$1';
SQL
}

standing_consumers() { # <organization> <name>: the ids of that name that may still call
  database <<<"select id from public.vault_consumers where org_id = '$1' and name = '$2' and revoked_at is null;"
}

write_consumer() { # <consumer> <organization> <name> <digest> <person>: both rows, or neither
  database <<SQL
begin;
set local role service_role;
do \$\$
begin
  if public.vault_consumer_issue('$1', '$2', '$3', 'server', '$4', '$5') <> 'issued'
     or public.vault_grant_issue('$(new_id)', '$2', '$1', '$FUNCTION', 1, $CALLS, now() + interval '$DAYS days', '$5') <> 'issued' then
    raise exception 'the consumer and its right were not issued, and nothing was written';
  end if;
end \$\$;
commit;
SQL
}

revoke() { # <consumer>
  [[ $1 =~ ^$UUID$ ]] || stop "that is not a consumer's id"
  database <<<"select public.vault_consumer_revoke(c.org_id, c.id) from public.vault_consumers c where c.id = '$1';"
}

issue() { # <address> <runtime folder>
  local address=${1%/} installer="$2/vault/deploy/install.sh" found organization person name standing consumer secret digest state
  [[ $address =~ ^https://[a-z0-9.-]+$ ]] || stop "the engine's address is https://host"
  [ -f "$installer" ] || stop "there is no $installer"
  [ -s "${UWU_VAULT_HOME:-/opt/uwu/vault}/secrets/inner.key" ] || stop 'install the program first, without a token'

  found=$(organization_of "$address")
  [[ $found =~ ^($UUID)\|($UUID)$ ]] || stop "one n8n connection at $address was expected, and there are $(grep -c . <<<"$found" || true)"
  organization=${BASH_REMATCH[1]} person=${BASH_REMATCH[2]} name=${address#https://}
  standing=$(standing_consumers "$organization" "$name")
  [ -z "$standing" ] || stop "$name has a consumer already: ${standing//$'\n'/, } (revoke it first, or keep it)"

  consumer=$(new_id)
  secret=$(openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n')
  digest=$(printf '%s' "$secret" | sha256sum | cut -d ' ' -f 1)
  write_consumer "$consumer" "$organization" "$name" "$digest" "$person"
  # said before the installer starts: an install that is cut short leaves a live consumer to take back
  echo "the consumer is $consumer. Should this end before it says so: sudo ./consumer.sh revoke $consumer"
  if ! printf '%s.%s\n' "$consumer" "$secret" | bash "$installer" "$2" "$COMPANY"; then
    state=$(revoke "$consumer") || true
    echo "the consumer is ${state:-still live}: $consumer" >&2
    stop 'the program did not take its credential'
  fi
  echo
  echo "issued to $name: consumer $consumer, $CALLS calls of $FUNCTION within $DAYS days"
  echo "to take it back: sudo ./consumer.sh revoke $consumer"
}

case ${1:-} in
  issue) issue "${2:?the address of the engine}" "${3:?the runtime folder}" ;;
  revoke) revoke "${2:?the id of the consumer}" ;;
  *) sed -n '2,10p' "$0" >&2; exit 2 ;;
esac
