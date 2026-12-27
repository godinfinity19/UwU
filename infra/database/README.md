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
finished: no step of it is run again.** The hosted project no longer exists.

- Its tools are `stack/move/copy.sh`, `stack/move/switch.sh`, `move/copy-role.sh` and the `DATABASE_PHASE` setting of
  the Switch workflow. `ready`, `take`, `lay`, `live` and `open` belong to the move.
- **There is no way back to the hosted project:** the owner deleted it on 27 December 2026. The ways back are the
  copies (`stack/README.md`). Never set `DATABASE_PHASE` to anything but `own`. The tools above can go now (`ISSUES.md`,
  `W-329`).
- **Nothing left over is deleted until the owner agrees to it** on the list they get at the end: the row the sealed
  hand-over wrote (`org_secrets`, key `handover.sealed_settings`) is still there. What else is temporary is in `W-329`.
- The site was closed for 7 minutes. The copy and its comparison took 15 seconds of them, and no write was lost. Why
  it was done this way is in ADR-229, and its steps are in this file's history.
