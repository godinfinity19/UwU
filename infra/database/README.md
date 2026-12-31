# The product's database, on a server of our own

| Folder | What it holds |
| --- | --- |
| `stack/` | The services themselves: PostgreSQL, sign-in, the data API, file storage and Redis. Its README says how they are put up, kept, copied and restored. |
| `mail/` | The three sign-in mails in both languages. `mails.mjs` writes them into `stack/mail/`. |

Why it is built this way: ADR-229, ADR-230 and ADR-231 in `DECISIONS.md`. A migration is written and run as
`supabase/README.md` says.

## Where it came from

The product's database moved here from a hosted Supabase project on 25 December 2026, and the owner deleted that project
two days later. So the ways back are the copies (`stack/README.md`). The tools of the move and their rehearsal are in this
repository's history (ADR-229, ADR-230).
