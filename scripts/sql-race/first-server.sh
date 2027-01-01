# The two scripts a person orders and ends the first paid server with (`runtime/provider/deploy/*.sql`), walked from the
# wish to the gateway's receipts. `ops-journal.sh` sources this file: the cluster, `P`, `expect` and the `first` database
# are its own.

# One script, run the way the runbook says; its last words.
by_hand() { # $1 the script, then psql's own variables
  local script="$ROOT/runtime/provider/deploy/$1"
  shift
  "${P[@]}" -d first "$@" -f "$script" 2>&1 | grep -v '^CONTEXT' | tail -1
}

# The first order of `$1` at `$2` cents a month.
first_order() {
  by_hand 1-first-order.sql -v org="$org" -v product="$1" -v cents="$2" -v payment='card 1' \
    | sed -e 's/^.*ERROR: *//' -e 's/uwu-prod-[0-9a-f-]*$/uwu-prod-<server>/'
}

# What the two scripts may have left behind: servers, wishes.
left() {
  "${P[@]}" -d first -c "select (select count(*) from public.managed_servers), (select count(*) from public.ops_desires)"
}

first_server() {
  local F=("${P[@]}" -d first) org id order written
  org=$("${F[@]}" -c "select id from public.organizations")
  written='The wish is written. The server will stand at the provider as uwu-prod-<server>'

  expect "CC no limits, no order" "$(first_order V153 768), $(left)" "no limits are written: nothing may be ordered, 0|0"
  "${F[@]}" -c "insert into public.ops_limits
    (servers, monthly_cents, orders_a_day, orders_a_day_each, ends_a_day, ends_a_day_each, wipes_a_day)
    values (1, 2000, 2, 2, 2, 2, 0)"
  expect "CC a month dearer than the limits" "$(first_order V153 2001), $(left)" \
    "these are not the limits of the trial: 1 server(s), 2000 cents, 0 wipe(s) a day, 0|0"
  expect "CC a product nobody named" "$(first_order V155 768), $(left)" \
    "not one of the two products the first server may be: V155, 0|0"
  expect "CC the first order" "$(first_order V153 768), $(left)" "$written, 1|1"
  expect "CC the same order again" "$(first_order V153 768), $(left)" \
    "a server is wished for already: look at that one first, 1|1"

  id=$("${F[@]}" -c "select server_id from public.ops_desires")
  order=$("${F[@]}" -c "set role uwu_ops; select intent_id from public.ops_reserve('$id', 1, 'create', 1, 'trial', 60)")
  expect "CC the gateway's receipt for it, and its terms" \
    "$("${F[@]}" -c "set role uwu_provider; select verdict, product, region, monthly_cents
      from public.ops_dispatch_once('$id', 1, 'create', 1)")" "dispatch|V153|EU|768"
  expect "CC the card it was paid on, kept with the receipt" \
    "$("${F[@]}" -c "select payment from public.ops_dispatches where intent_id = $order")" "card 1"
  "${F[@]}" -c "set role uwu_provider; select public.ops_dispatch_answer($order, 'accepted', '4242')" >/dev/null
  "${F[@]}" -c "set role uwu_ops; select public.ops_settle($order, 1, 'accepted', '4242')" >/dev/null

  expect "CC an end of a server nobody wished for" \
    "$(by_hand 2-end-it.sql -v server=00000000-0000-0000-0000-000000000000 | sed 's/^.*ERROR: *//')" \
    "the end was not written, and nothing was changed"
  expect "CC the end" "$(by_hand 2-end-it.sql -v server="$id")" \
    "The end is written. If the server was ordered, a mail says within minutes which day the provider ends it on."
  expect "CC a first order after the first" "$(first_order V153 768), $(left)" \
    "a server was ordered before: this is for the first one alone, 1|1"
  "${F[@]}" -c "set role uwu_ops; select verdict from public.ops_reserve('$id', 1, 'cancel', 1, 'trial', 60)" >/dev/null
  expect "CC the gateway's receipt for the end" \
    "$("${F[@]}" -c "set role uwu_provider; select verdict, reference from public.ops_dispatch_once('$id', 1, 'cancel', 1)")" \
    "dispatch|4242"
}
