# The product's database, on a server of our own

| Folder | What it holds |
| --- | --- |
| `stack/` | The services themselves: PostgreSQL, sign-in, the data API, file storage and Redis. Its README says how they are put up, kept, copied and restored. |
| `mail/` | The three sign-in mails in both languages. `mails.mjs` writes them into `stack/mail/`. |
| `rehearsal/` | `visitor.mjs` looks at a live site with no account and writes nothing. The rest rehearsed the move and the way back on one machine: two stacks, the site's own build in a real browser, made-up people. |
| `move/` | `copy-role.sh`, for the move alone. |

Why it is built this way: ADR-229, ADR-230 and ADR-231 in `DECISIONS.md`. A migration is written and run as
`supabase/README.md` says.

## The move of 25 December

The product's database moved from the hosted Supabase project to this stack on 25 December 2026. **The move is
finished: no step of it is run again.** The hosted project is an old copy and nothing is written to it.

- Its tools are `stack/move/copy.sh`, `stack/move/switch.sh`, `move/copy-role.sh` and the `DATABASE_PHASE` setting of
  the Switch workflow. `ready`, `take`, `lay`, `live` and `open` belong to the move.
- **Going back loses whatever was written since.** `switch.sh back` refuses, and `back --lose` is the owner's word
  alone. Both end with the hosted project, which is due before 1 January 2027: from then on the ways back are the
  copies (`stack/README.md`). Nothing calls that project since the release of `CL-350`.
- **Nothing left over is deleted until the owner agrees to it** on the list they get at the end: the row the sealed
  hand-over wrote (`org_secrets`, key `handover.sealed_settings`), the copying role on the old database, and the last
  copy there, which the privacy page says is deleted within 7 days of the move. What else is temporary is in `ISSUES.md`,
  `W-329`.
- The site was closed for 7 minutes. The copy and its comparison took 15 seconds of them, and no write was lost. Why
  it was done this way is in ADR-229, and its steps are in this file's history.
