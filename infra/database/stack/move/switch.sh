#!/usr/bin/env bash
# The hour the product's database moves here: the server's half. The site's half is the repository's. As root.
#   ready          is everything in its place? Changes nothing; ends with 1 if anything is not
#                  (then, once the site has stopped writing: copy.sh quiet take lay files compare)
#   live           only within 15 minutes of a comparison that said the same: this stack is marked as serving, so nothing can
#                  be laid over it again; Rust Ops turns to it; a nightly copy starts at once, on its own
#   (the site turns, and is looked at)
#   back           the way back: Rust Ops to the old one again and the mark away. Refused when this side holds work the old one
#                  does not, and it names the tables; `back --lose` goes all the same, and is the owner's word alone
# What people do here after `live` is not written to the old one. So a way back without loss ends with the first change.
set -euo pipefail
umask 077
. "$(dirname "$0")/../lib.sh"; load
OPS=/etc/uwu-ops/uwu-ops.env BAD=0
is() { if (eval "$2") >/dev/null 2>&1; then echo "ok   $1"; else echo "NOT  $1"; BAD=1; fi; }
ops() { [ -s "$OPS" ]; }
turn_ops() { systemctl restart uwu-ops; sleep 5; echo "Rust Ops: $(systemctl is-active uwu-ops)"; }
asked() { docker exec -i "$STACK-db-1" psql -U supabase_admin -h /var/run/postgresql -d postgres -XqAt -c "$1"; }
case ${1:-} in
  ready)
    is "all six services are healthy" '[ "$(docker ps --filter "label=com.docker.compose.project=$STACK" --filter health=healthy -q | wc -l)" = 6 ]'
    is "it does not serve yet" '[ ! -e "$H/LIVE" ]'
    is "the secrets for the old one" '[ -n "$(held DATABASE_COPY_PASSWORD)" ] && [ -n "$(held SUPABASE_SERVICE_ROLE_KEY)" ]'
    is "a token of the old sign-in is believed" 'printf %s "$OLD_PUBLIC_KEYS" | grep -q kid'
    is "sign-in mails have a host and a password" '[ -n "$MAIL_HOST" ] && [ -n "$(held SUPPORT_MAIL_PASSWORD)" ]'
    is "both timers of the copies are on" 'systemctl is-active uwu-copies-hourly.timer && systemctl is-active uwu-copies-nightly.timer'
    is "a nightly copy lies in the bucket" '"$H/copies.py" list | grep -qE "^daily: [0-9]"'
    is "the outer name answers, and is shut" '[ -z "${OUTER_URL:-}" ] || [ "$(curl -s -m 15 -o /dev/null -w "%{http_code}" "$OUTER_URL/healthz")" = 403 ]'
    is "10 GB are free" '[ "$(df --output=avail -k "$H" | tail -1)" -gt 10000000 ]'
    exit $BAD ;;
  live)
    [ -s "$H/COMPARED" ] && [ $(($(date +%s) - $(stat -c %Y "$H/COMPARED"))) -lt 900 ] || { echo "no comparison from the last 15 minutes that said the same: copy.sh quiet take lay files compare" >&2; exit 9; }
    date -u +%FT%TZ > "$H/LIVE"; rm "$H/COMPARED"
    if ops; then
      cp -p "$OPS" "$OPS.before-move"
      sed -i "s|^UWU_OPS_JOURNAL=.*|UWU_OPS_JOURNAL=\"host=$SOCKET_FOLDER dbname=postgres user=uwu_ops\"|; /^UWU_OPS_JOURNAL_ROOT=/d" "$OPS"; turn_ops
      echo "its session here: $(asked "select count(*) from pg_stat_activity where usename = 'uwu_ops'")"
      systemctl start --no-block uwu-copies@nightly.service
    else echo "(no Rust Ops on this machine)"; fi
    echo "serving since $(cat "$H/LIVE")" ;;
  back)
    if ! "$H/move/copy.sh" compare > "$H/BACK" 2>&1; then
      echo "this side is not as the old one:"; grep -E '^[<>] rows' "$H/BACK" | awk '{print "  " ($1 == ">" ? "here " : "there"), $3, $4, "rows"}' | sort -k2,2 -k1,1
      [ "${2:-}" = --lose ] || { echo "nothing was changed. What is here alone would be lost: that is the owner's word (back --lose)" >&2; rm "$H/BACK"; exit 9; }
    fi
    rm -f "$H/BACK" "$H/LIVE" "$H/COMPARED"
    if ops && [ -e "$OPS.before-move" ]; then mv "$OPS.before-move" "$OPS"; turn_ops; fi
    echo "the old one serves again, from this machine's side" ;;
  *) sed -n '2,13s/^# //p' "$0"; exit 2 ;;
esac
