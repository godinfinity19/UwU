# The product's database, on a server of our own

| Folder | What it holds |
| --- | --- |
| `stack/` | The services themselves: PostgreSQL, sign-in, the data API, file storage and Redis. Its README says how they are put up, kept and copied. |
| `mail/` | The three sign-in mails in both languages. `mails.mjs` writes them into `stack/mail/`. |
| `rehearsal/` | The whole move and the way back on one machine: two stacks, the site's own build in a real browser, made-up people. `visitor.mjs` looks at a live site with no account and writes nothing. |
| `move/` | `copy-role.sh`: the read-only role the old database is copied with. It exists for the move alone. |

Why it is built this way: ADR-229, ADR-230 and ADR-231 in `DECISIONS.md`.

## The move

Two halves, in one order. The site's half is the **Switch** workflow (GitHub, Actions; setting `DATABASE_PHASE`; it runs
from `main` and changes production). The server's half is run as root in `stack/`. No step begins before the one above
it has said what is in the last column.

| | Where | Step | Go on when |
| --- | --- | --- | --- |
| 1 | site | `/api/health` on both hosts | `databasePhase: supabase` and `ownDatabaseAnswers: true` |
| 2 | server | `move/switch.sh ready` | every line begins with `ok` |
| 3 | site | the dashboard's Runs page and the publications | no run is working, no publication is `uploading` |
| 4 | site | Switch to `moving`, then wait three minutes | both hosts said `moving` five times running |
| 5 | server | `move/copy.sh quiet take lay files compare` | it ends with 0 |
| 6 | server | `move/switch.sh live`, within 15 minutes of step 5 | Rust Ops is `active`, with its session here |
| 7 | site | Switch to `settling` | both hosts say `settling` |
| 8 | anywhere | `node infra/database/rehearsal/visitor.mjs https://uwumat9.com https://dashboard.uwumat9.com` | it ends with 0 |
| 9 | site | Switch to `own` | both hosts say `own` |
| 10 | server | `move/switch.sh open`, at once | it says so |
| 11 | site | `/api/health`, the minute's checks, the error tracker | an engine's last check is newer than step 9 |

- **Step 4 waits** because a part of the site that was already running keeps the old setting until Cloudflare lets it go.
- **`quiet` may refuse once.** The old database counts a write up to ten seconds after it was made, so one made just
  before the pause can show up inside the look. Ask again; a second refusal is something that still writes.
- **In `moving` nothing is served but the public pages**, and every machine that calls is told to come back. In `settling` people
  can sign in and look, and nothing writes by itself. In `own` everything runs.

## The way back

- **Before step 10 it is free.** Switch to `moving`, `move/switch.sh back` on the server, Switch to `supabase`. `back`
  compares first: it goes when nothing but sign-ins came, and otherwise refuses and names the tables. Who signed in
  while it settled signs in once more, and a sign-in link sent then stops working.
- **After step 10 it costs what people did since**, because nothing is written to the old one any more. `back` always
  refuses then. `back --lose` goes all the same, and is the owner's word alone.

## What it took

Measured on 25 December 2026 with the real data: the copy and its comparison 15 seconds, `live` 6 seconds, `back`
6 seconds. A setting takes about a minute to turn, and the wait in step 4 is three. In five rehearsals the first thing
the site wrote by itself came 18 to 73 seconds after `own`: from there on the two databases differ.

A page that was open during the pause says "This page could not load" when a button on it is pressed, not the pause's
own words. Nothing is written, and once the site is open again a reload is enough: nobody signs in again for it.

## Afterwards

1. The next deploy takes away the sealed hand-over (`app/src/app/(dashboard)/platform/handover/`, its words and the row
   it wrote) and the privacy page's words for the old home.
2. `move/copy-role.sh <scram-verifier.py> --drop` prints the line that removes the copying role from the old database.
3. A day later `OLD_PUBLIC_KEYS` in `stack/settings.env` is emptied: every old sign-in ticket has ended by then.
4. Within seven days the last copy at Supabase is deleted, as the privacy page says. The owner gives the word for it.
