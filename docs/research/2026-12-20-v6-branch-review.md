# Review of `claude/new-vision-rust` (2026-12-20)

- **Fixed point:** `3db972b6` (`origin/claude/v5-foundations`, the branch this one is stacked on); 22 commits (21
  and a merge of `main`), 64 files outside `NewVisionRust/` and `.claude/skills/`.
- **Method:** inline, in the thread that wrote the code, because ADR-176 and the owner's order forbid sub-agents:
  `code-review`'s two axes (Standards, Spec) kept apart, then `differential-review`'s security pass on the files that
  hold privileges, credentials, signatures or gates. The reviewer is the author, so this is not an independent read:
  a second reader is still owed before any merge.
- **Confidence:** medium. Every source file under `runtime/*/src`, the migration, the gate scripts and
  `app/src/lib/entitlements` were read whole or measured; tests were read where a finding depended on them.

## Standards

| # | Finding | Rule | Kind | State |
|---|---|---|---|---|
| S1 | `Verifier`'s comment still said its real adapter waited on a reviewed crate; `Ed25519Verifier` has been it since ADR-186 | CLAUDE.md §3, project rules §7 ("no stale comment") | hard | fixed `6de7890b` |
| S2 | `plan()` was 59 lines over two questions | CLAUDE.md §3 (a function about 40 lines) | judgement | fixed `6ecb0fb9`: `command_for` (a `ControlFlow`) and `next_attempt`, behaviour pinned by 18 planner tests, the reconcile tests and the simulation |
| S3 | `runtime/ops/src/postgres.rs` is 454 lines | CLAUDE.md §3 (a file about 300 to 400) | judgement | kept whole: one adapter at one seam, one responsibility; split into a folder when it grows again |
| S4 | Primitive Obsession: every time is a bare `u64` of milliseconds, on two clocks (the journal's and the controller's), and nothing in the types tells them apart. The defect in Spec (c) is this smell's cost | smell baseline | judgement | `W-225` |
| S5 | `verify::check` takes seven parameters, one a boolean (`expiry_applies`) | smell baseline (Data Clumps, a flag argument) | judgement | kept: the two public functions name what the flag means |
| S6 | A journal fault's detail never reaches a log: every failure that is not a rule's refusal becomes `Unavailable` | project rules §7 (fail loudly) | known | `W-219` (3) |

Mechanical checks over the same files: no `unwrap`, `expect`, `unsafe`, `println!`, `dbg!` or unfiled `TODO` in
`runtime/*/src`; no `any`, `@ts-ignore` or `throw` in `app/src/lib/entitlements`; every function at or under about 40
lines after S2.

## Spec (`NewVisionRust/` and the owner's answers of 2026-12-20)

**(a) Asked for and missing or partial.** All registered: Rust Ops has no provider adapter and no runner, and its
Postgres journal cannot reach Supabase yet (`W-219`); the authority machine has no table or door (`W-220`); Rust Agent
has no executor, manifest decoder, enrolment of the signer's key or rollback guard (`W-221`); the entitlements model
has no table, adapter or numbers (`W-222`); no gate matches the lock against RustSec (`W-224`). Of the six crates the
owner approved, four are in use (`tokio`, `tokio-postgres`, `ed25519-dalek`, `sha2`); `serde` with `serde_json` and an
HTTP client wait for the manifest decoder and the provider adapters.

**(b) Not asked for.** None found. The skill gate answers the owner's order to enforce skills; the branch reading and
the n8n Embed note answer his feedback and his side question.

**(c) Looks implemented, was wrong.** The Postgres journal stamps leases and attempts with the database's clock and
the controller judged them with its own (`MASTER-PLAN.md` line 194: "checks ownership, revision and lease, then
observes actual provider state"; line 193: "Never provision, resize or charge silently."). A controller whose clock ran
ahead retired an ended allocation before its order had had its time to show, so a server that showed later stayed
ordered and billed with no one to cancel it; the seeded simulation found it at seed 302 once controllers' clocks were
skewed. Fixed in `25974a78` (ADR-188, amended).

**Owner's answers checked against the code.** A package opens workflows up to its ceiling tier and no higher, and a
larger package may hold more workflows of a lower tier (`admit`, `TIER_UNITS`, ADR-185); products sold alone stand
beside packages. Managed and self-managed modes follow the plan's diagram: the owner asks, intake drains, the record is
sealed, access is revoked past the irreversible point, and a restore reinstalls the host clean before it is resumed
(`authority.rs`, ADR-182). 0033 is approved for production and waits on the owner's run (`OWNER_TASKS` د-٦٤).

## Security (differential review)

**Triage.** HIGH: `supabase/migrations/0033_ops_journal.sql` (a role, five privileged functions), `runtime/ops/src/
postgres.rs` (credentials, TLS), `runtime/agent/src` (signatures, digests, what a host applies), `scripts/
skill-gate.mjs` and `scripts/memory-check.mjs` (a push gate), `runtime/Cargo.lock` (92 crates). MEDIUM: the
controller (`reconcile`, `plan`, `authority`: it orders and cancels paid servers) and `app/src/lib/entitlements` (who
may install what). LOW: tests and documents.

**Removed code.** The branch removes no guard. `default-privileges.test.ts` lost two lines that required the server to
write every table; they are replaced by stricter tests: the server only reads the two journals, and may delete from
every table but them, under both privilege defaults (W-223, `CL-198`).

| # | Area | Finding | Severity | State |
|---|---|---|---|---|
| D1 | 0033 | No finding. Every door pins `search_path = ''`; `EXECUTE` is revoked from `public`, `anon`, `authenticated` and `service_role` and granted to `uwu_ops` alone; both tables have RLS with a read policy for `uwu_ops` only; `uwu_ops` is `nologin` until the owner gives it a login | none | held by `ops-journal.test.ts`, `default-privileges.test.ts`, the SQL races and the Rust contract on PostgreSQL 16 |
| D2 | `postgres.rs` | No injection (constant statements, typed parameters, `query_typed`); the password is never printed (`Debug` by hand, errors mapped to fixed words). Sharp edge: `sslmode=require` verifies nothing by itself; the TLS connector the caller passes must check the certificate, and one that accepts any certificate passes every check here | medium until production's connector exists | `W-219` (1) |
| D3 | agent | The signature is checked before any field is believed; the signed bytes read one way only (every field parsed into an alphabet without spaces or line breaks, and the types that carry them are sealed); Ed25519 is verified strictly and weak keys are refused | none | `tests/crypto.rs`, `tests/verify.rs` |
| D4 | agent | Open, already registered: a signed older release can be replayed within its day (`W-221` (د)); the executor must apply the bytes it hashed, not read the file again (`W-221` (هـ)) | medium, before the executor | `W-221` |
| D5 | agent | `FileJournal` opens its path with `create` and `append`, following a symbolic link: its folder must be writable by the agent alone, or another local user could point the journal elsewhere | low (nothing deployed) | added to `W-221` |
| D6 | gates | The skill gate runs git without a shell (`execFileSync`). It only warns when `origin/main` is missing, and reads no commit when git fails, so a clone without `origin/main` pushes unchecked. Making it fail needs CI's checkout read first, since CI fetches one commit | low | recorded here; the change waits on reading CI with the owner |
| D7 | lock | 92 crates; matched by hand against RustSec (no advisory) and the two-week rule (none younger); nothing matches it automatically | medium over time | `W-224` |

**Blast radius.** Nothing here is deployed: the Rust crates have no production caller, the `postgres` feature is off
by default, 0033 is not applied, and the entitlements code has no caller. The skill gate runs on every push.
