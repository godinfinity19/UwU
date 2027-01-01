# The provider gateway on a server

`uwu-provider` holds the keys of the hosting provider and decides every order, end and wipe for itself (ADR-249). It runs
beside Rust Ops and the database, takes commands on 127.0.0.1 alone, and reaches the provider only through its way out.

| File | Where it goes | What it is |
|---|---|---|
| `uwu-provider`, `uwu-provider-exit` | `/usr/local/bin/` | the gateway, and its way out to the provider's two hosts |
| `uwu-provider.sysusers` | `/etc/sysusers.d/uwu-provider.conf` | the user both the gateway and its helpers run as |
| `uwu-*.service`, `uwu-*.timer`, `uwu-*.path` | `/etc/systemd/system/` | the units |
| `sandbox.conf` | `/etc/systemd/system/uwu-provider-.service.d/` | what the four units with a key or the way out are held to; none of them starts without it |
| `uwu-provider.env.example` | `/etc/uwu-provider/uwu-provider.env` | the settings, none of them a secret |
| `limits.example.json` | `/etc/uwu-provider/limits.json` | what may be ordered, and how much of it |
| `tell.py` | `/opt/uwu/provider/tell.py` | the mails, through the stack's own `/opt/uwu/data/trouble.py` |
| `seal-users.py` | `/opt/uwu/provider/seal-users.py` | seals the provider's two users, typed by whoever holds them |
| `provider-users.mjs` | nowhere here: the account owner's own computer | makes those two users at the provider |
| `1-first-order.sql`, `2-end-it.sql` | nowhere here: run once by the tables' owner | the wish for the first server, and its end |

Everything is Root's, 0644, and the programs, `tell.py` and `seal-users.py` 0755. Nobody but Root may write any of it: the gateway refuses
limits that somebody else could change.

## Before

- Migration 0061 is applied, and its row in `ops_limits` holds the same numbers as `limits.json`. An order has to pass
  both. As the tables' owner, for the trial of one server:

  ```sql
  insert into public.ops_limits
    (servers, monthly_cents, orders_a_day, orders_a_day_each, ends_a_day, ends_a_day_each, wipes_a_day)
  values (1, 2000, 2, 2, 2, 2, 0);
  ```

  The columns ending in `_each` are one organization's own day. A command a full limit turns down is not lost: Rust Ops
  asks for it again, after longer and longer waits, an hour at most, until there is room or nobody wants it.
- The database's stack lets `uwu_provider` in through its socket (`infra/database/stack/start/pg_hba.conf`), and has made
  the group `uwu-data-socket`, which opens the socket's folder to the gateway and to Rust Ops alone.
- At the provider: three users of its API, never the account's owner. The reader reads instances, their history and images;
  the orderer creates and cancels instances; the wiper reinstalls, and is not made while wipes are shut. The provider's
  panel offers ready-made roles alone, none of them this narrow, so the first two are made through its API by
  `provider-users.mjs`, on the computer of whoever owns the account and never here, in a terminal (on Windows,
  PowerShell). It asks for the owner's sign-in and shows nothing that is typed, says the whole plan and waits for a yes,
  reads back what was made, keeps nothing, and may be run again. A right to order or cancel is asked for under that call's
  own name or not at all. A line that begins with "Careful" names something the provider can do to a server that neither user
  is for, and for which it lists no right of its own: the yes waits until the provider has said whose right it is. Only after
  "Both were made" are the passwords chosen, by the link the provider mails to each user: long, generated ones, since these
  two sign in with a password alone.
- The agents' door on our site is open (`OPS_AGENT_DOOR=1`): a server's agent knocks there at its first boot, and a wish
  that waits is told of only while it is.
- Two free ports: `ss -ltn` shows neither 7801 nor 7802, or the settings name two others.

## The settings

- `limits.json`: `neverTouch` holds the provider's own number of every server that is ours already, and the gateway does
  not start while it is empty. `products` holds what one month of each costs us in euro cents, VAT in it: the sum the
  provider's own checkout shows for it on the day, looked up as if the server were bought there and left before paying. The
  provider names no price when it takes an order, so this number is what every mail repeats and what the limits count. The
  example's 640 is V153's list price on 8 December 2026 without VAT (V154's was 830), and only holds the place.
  `agent.program` is the first digest in the `programs.json` of the release that runs, read from that release's own
  files; `agent.signer` is the public half of the key our releases are signed with.
- `monthlyCents` and `servers` count months alone. The provider also asks a one-time setup fee for some plans on a contract of
  one month, Core VPS 4 among them ([its help centre](https://help.contabo.com/en/support/solutions/articles/103000398194));
  the amount stands on its price page only, and every server ordered here is on such a contract. So before a limit is
  written, the fee is read off that page the same day, and the two are chosen so that each server's month and each server's
  fee, VAT in both, stay inside the money that was allowed. For the trial that is one month and one fee inside 20 euro; if
  they are more, nothing is ordered until whoever pays agreed to the sum.
- `UWU_PROVIDER_OPS_SIGNER`: what `uwu-ops public-key` prints for Rust Ops' command key.

## The secrets

Each is sealed on the server, by whoever holds it, and is typed nowhere else. The provider's two users first, in a
terminal (`ssh -t`): the program shows nothing that is typed, takes no password under sixteen letters, and seals neither
user before both could sign in and were found to read what their role reads and no more. The account owner's sign-in is
refused there, and so are the two the wrong way round:

```sh
/opt/uwu/provider/seal-users.py
```

No snapshot and no image of this machine is kept at any provider: its copies are the encrypted ones the data services make.
Where one was made, every secret here is made anew.

The one other secret is the journal's password. It is made here and leaves this machine only as its verifier. Rust Ops
keeps a password of its own under `journal-password` in the same folder, so this one lies beside it under another name:

```sh
umask 077; install -d -m 0700 /etc/credstore.encrypted
D=$(mktemp -d -p /run); openssl rand -base64 32 | tr -d '\n' > "$D/p"
systemd-creds encrypt --name=journal-password "$D/p" /etc/credstore.encrypted/provider-journal-password
python3 -I /usr/local/share/uwu-ops/scram-verifier.py < "$D/p"; rm -r "$D"
# as the database's owner:  alter role uwu_provider login password '<the line above>';
```

## The first start

```sh
systemd-sysusers /etc/sysusers.d/uwu-provider.conf && systemctl daemon-reload
systemctl enable --now uwu-provider-exit
systemctl start uwu-provider-open-record                    # once: reads the provider, writes down what stands already
journalctl -o cat -u uwu-provider-open-record | tail -3
systemctl enable --now uwu-provider-gate uwu-provider-compare.timer uwu-tell-provider.path uwu-tell-provider.timer
systemctl start uwu-tell-provider uwu-provider-compare
```

It stands when all of these do:

- a mail says that the record was opened: the way every order will be told of works
- `journalctl -o cat -u uwu-provider-compare` ends with "Everything at the provider is as the record holds it."
- `curl -s -o /dev/null -w '%{http_code}' -d '{}' http://127.0.0.1:7801/api/ops/hosting` prints 401
- `systemd-analyze security uwu-provider-gate uwu-provider-exit` says OK for both

Then Rust Ops is pointed at it: `UWU_OPS_DOOR=http://127.0.0.1:7801` in its settings, and it is started again.

## The first server

It is ordered by one wish, which a person writes once: nothing in the product writes one. The wish buys nothing by itself.
Rust Ops reads it, and the gateway orders it only inside both limits.

**Before, the same day.** Each of these is looked at, and written down where whoever pays can read it:

- The price of one month, the setup fee, the VAT and the currency, as the provider's checkout shows them for the same
  server on a contract of one month. The month with its VAT is the product's number in `limits.json`, and the wish has to
  name that very number, to the cent.
- `servers` is 1 in both limits. It counts the servers ordered here and no others, so one that was bought by hand before
  takes no room in it, and the number stays 1 for the trial.
- No wish waits already. One that does is bought by itself on the day there is room for it, so this is asked before any
  limit is raised too:

  ```sql
  select d.server_id, d.product, d.monthly_cents, d.written_at from public.ops_desires d
   where d.desired = 'running' and d.product is not null and not exists (
     select 1 from public.ops_intents i
      where i.server_id = d.server_id and i.kind = 'create' and i.outcome = 'accepted');
  ```

- The agent's program is still served, and is the one `limits.json` names. The site serves the program of its release and the
  two before it, so a digest written down long ago is replaced by the first one in `programs.json`:

  ```sh
  curl -fsS "https://<the door's host>/agent/uwu-agent-<the digest in limits.json>" | sha256sum
  ```

- The last comparison ended well: `systemctl start uwu-provider-compare`, and its words in the journal.

**The order,** as the tables' owner, on the press of whoever pays. The script checks the limits and that nothing was wished
for or ordered before, and a check that fails changes nothing:

```sh
psql -X -v ON_ERROR_STOP=1 -v org=<organization> -v product=V153 -v cents=<the same number> \
     -v payment=<the card that was pressed> -f 1-first-order.sql
```

A mail says what was ordered, and another what the provider answered. When the provider asks for a payment first, or is asked
too often, its answer leaves the order without a known end, and a person settles it as written below. No second wish is ever
written to hurry one.

**The hour after it stands:**

- **Its host was let in:** the site's log says `let its host in` with the server's id. When it does not within the hour, the
  host's own journal is read through the provider's rescue system. What cannot be mended there is ended as below, and the
  cause is found before another is ordered.
- **VNC is turned off** in the provider's panel, as its own pages advise, and whether it was on by itself is written down with
  the rest.
- **What answers from outside.** From a machine that is not ours, on both its addresses: `nmap -Pn -p- <its IPv4 address>` and
  `nmap -6 -Pn -p- <its IPv6 address>`. No port is open. SSH never starts on a host of ours (`src/first_boot.rs`), and its
  components answer on the loopback alone.
- **The invoice and the contract** in the panel say the sum and the one month that were written down before the order.
- **Whether a password was mailed,** to the provider's account, for a server nobody asked one for. It opens nothing: the
  host locks every password before it is ready. If one came, that is written down too, so that nobody wonders later.

Who has to go in on a host comes by the provider's rescue system, a system of its own that the host's disk is mounted in.
Nothing is opened on the host for it.

**Its end** is a wish too, and never a press in the panel, so that the journal, the record and the provider all say it:

```sh
psql -X -v ON_ERROR_STOP=1 -v server=<the id the first script said> -f 2-end-it.sql
```

A mail says which day the provider ends it on. The same day, after this end and every other, the panel shows that day on the
server and the provider's own mail has come. Nobody presses "Revoke cancellation" on a server of ours. One whose last day was
taken back counts against the limits again, and holds every later order until a person has looked; it is then ended again in
the panel.

## What it tells of

- Each line of its record, in words, within a minute: an order, an end, a wipe, an answer that never came.
- A unit that failed, once systemd no longer tries it again by itself: the way out after five minutes, the gateway after
  half an hour, the comparison after most of an hour, these mails themselves at once. One unit is told of three times in six
  hours at most. Then somebody starts it, once what the mail names is mended:
  `systemctl reset-failed <unit> && systemctl start <unit>`.
- A wish that is not met within its hour, by the site and once. A provider that did not let the gateway sign in, or did not say
  which system there is, leaves nothing to settle: no command left, and Rust Ops asks again after longer and longer waits.
- Once a day whatever the provider and the record do not both say, every day until it is settled. The same look tries the
  two readings every order begins with, by the reader alone: that the system a server gets is listed there exactly once,
  and that a search for a name no server has comes back empty. What would stop an order is known before one is wanted.

## A difference, or a record that was lost

The gateway does not start on a record that is missing, was changed by hand, or went back: lines you were mailed are not
in it, as after its own folder was put back to an earlier day. It knows by the mark in `/var/lib/uwu-tell-provider`, which says
how far the record was told and which only Root writes; a line the mail had not told yet, a minute's worth, is not in the mark.
A whole disk put back takes the mark and the database back with the record. What holds then is the provider's own list: a server
under one of our names that the record does not have holds every later order, and the next comparison mails it.
To settle one, first look at the provider's own panel, and at the mails, for what is true. Then open the record anew; the
old one is kept, never deleted, and the mark stays, since a record opened later, by the server's clock, owes it nothing:

```sh
systemctl stop uwu-provider-gate
mv /var/lib/uwu-provider/record "/var/lib/uwu-provider/record.$(date +%F-%H%M)"
systemctl start uwu-provider-open-record && systemctl start uwu-provider-gate
```

The provider's servers under our names are in the new record from its first lines, so they still count against the limits.
When opening it refuses, as over a server whose product or region has no price in `limits.json`, the old record is moved back
to its place and the gateway started on it: it can end servers while the reason is looked into.

Only a server ordered here carries one of our names, `uwu-<environment>-<an allocation>`. One that was bought by hand is never
given one in the panel: it would hold every later order.

"Is not at the provider" is said of a server the provider shows no more though nobody ended it, and no order leaves while it
is said. First ask the panel whether the server stands. If it does, the reader's key lost its sight of it: mend what that
user may see, and leave the record as it is. If it does not, open the record anew. The database goes on counting it, so its
limits have to make room for it.

An order or an end that "got no answer and may have happened" is asked about at the provider by itself. An end settles without
anybody: once the server shows its last day it is accepted, and while it still shows none an hour later the end is sent again.
An order of which the provider shows nothing, and an end of a server it no longer shows, wait for a person. They look in the
panel under the servers, the orders **and the unpaid orders**, and write what they found as the database's owner; the receipt
and the journal are written at once, with who looked and why. After `refused` the next try leaves a day after the first at the
soonest:

```sql
select id, server_id, kind, generation from public.ops_intents where outcome = 'unknown';
select public.ops_dispatch_found(<id>, 'accepted' or 'refused', '<server number>', <the day it ends, or null>,
                                 '<your user id>', '<what the panel showed>');
```

## Wipes

Wipes are shut: `wipesADay` is 0 here and in `ops_limits`, no unit loads a wiper's key, and the gateway refuses a wiper's key
while the number is 0. Opening them is a change of its own, which brings an approval the site cannot give by itself.

## A new version, and the way back

The two programs are replaced together and the gateway is started again; the record's form is part of the program, so the
one before is kept beside it (`uwu-provider.before`) until a day's comparison has passed. The way back is the same step
with the kept programs. To stop ordering at once: `systemctl stop uwu-provider-gate`. What was ordered stays, and Rust Ops
asks again later.
