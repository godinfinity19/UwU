#!/bin/sh
# Makes the password of the role that copies the old database, once, and prints the query that creates that role there.
#
#   sudo sh copy-role.sh <scram-verifier.py>         the query, for the old database's SQL editor
#   sudo sh copy-role.sh <scram-verifier.py> --drop  the query that removes the role once the move is over
#
# The password is made on this server and never leaves it: what is printed holds its verifier, from which it cannot be
# read back (runtime/ops/deploy/scram-verifier.py). The role reads every table, whoever's rows they are, and changes
# none; the database refuses its password from the day named below, removed or not.
set -eu
umask 077

VERIFIER=${1:?the path of scram-verifier.py}
FOLDER=${UWU_DATABASE_FOLDER:-/etc/uwu-database}
PASSWORD=$FOLDER/copy-password
LAST_DAY='2026-12-29 00:00:00+00'

if [ "${2:-}" = --drop ]; then
  echo 'drop role if exists uwu_copy;'
  exit 0
fi

install -d -m 0700 "$FOLDER"
if [ ! -s "$PASSWORD" ]; then
  head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n' > "$PASSWORD.part"
  mv "$PASSWORD.part" "$PASSWORD"
fi

cat <<SQL
begin;
create role uwu_copy login bypassrls connection limit 5
  password '$(python3 -I "$VERIFIER" < "$PASSWORD")'
  valid until '$LAST_DAY';
grant pg_read_all_data to uwu_copy;
alter role uwu_copy set default_transaction_read_only = on;
commit;
select rolname, rolvaliduntil from pg_roles where rolname = 'uwu_copy';
SQL
