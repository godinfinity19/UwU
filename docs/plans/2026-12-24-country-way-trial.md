# The 29-country trial: what goes out with the launch, and what is removed after it

Written on 2026-12-24 by the YouTube thread from this branch at `2e50d188`, checked against the code by the launch and
kept here because it is a removal list: it goes with stage 3. The owner's words of 2026-12-24 (18:47 UTC): the trial is
approved, and once its result is known it must be "as if it had never been there", its code included (ADR-228).

## With the launch (approved by the owner)

1. Migration `0049_portability_exports.sql`: two new tables, expand only. They are the product and stay.
2. Media service 0.18.0 on the engine the trial uses: done on both engines on 2026-12-24. One older than 0.17.0 waits for an upload that never comes (`file-late`).
3. The privacy sentence, in section 5 of `app/src/app/(site)/privacy/page.tsx` in both languages (`935e5cb0`), read against the code first. It is the product's and stays.
4. **Later, not with the launch:** the Worker setting `DOOR_TRIALS=automatic:<id of the trial workspace>`, once that workspace exists. No code is needed: the switch is in the product already (`door-trials.ts`, ADR-215), and unset it opens nothing.

## What exists only for the trial: the removal list

| # | What | Where | Goes |
|---|---|---|---|
| 1 | The friend's permission at Google and their channel's connection | their Google Account, `portability_grants`, `publishing_accounts` | Stage 1 |
| 2 | Their videos' list, exports, runs, jobs, drafts, clips | the database and the engine's disk (the run folders) | Stage 1 |
| 3 | The recordings on this PC with their face, name or address on them, and the browser profile used for filming | `screencast/` | Stage 1, all but the finished film |
| 4 | The trial account, its workspace, its engine connection and install | Supabase Auth and the database | Stage 2 |
| 5 | The setting `DOOR_TRIALS` | the Worker | Stage 2 |
| 6 | The film sent with the request | YouTube, Unlisted | Stage 2, by the owner |
| 7 | The switch's own code: `content-repost/door-trials.ts` and its test, `doorTrials()` in `lib/env.ts`, the line in `app/.env.example`, the `trial` part of `long-to-shorts/page.tsx`, `open-doors.tsx` and the design preview, the `DOOR_TRIALS` lines of the tests, and what CLAUDE.md says of it | the repository | Stage 3 |

**Stays, because it is the product:** `lib/google-way/`, `lib/google-portability/`, `lib/portability/`, `lib/archive/`, the media service's part, the tables of `0049`, the privacy sentence. `google-portability/stand-in.ts` is a tests' helper that no page or route imports; it stays with its tests.

**Cannot be undone:** the friend's consent uses one of the 100 places for unapproved scopes that the Google project has for life.

## When

- **Stage 1, the day the owner has submitted the request.** Nothing of the friend is needed after that, unless Google asks for a new recording; then they sign in once more.
- **Stage 2, when Google gives its final answer** (it names about 10 business days, with no promise). Until then the path stays reachable: Google's in-app testing guide says its reviewers may ask to sign in and try the consent themselves (https://support.google.com/cloud/answer/13807382, read 24 December). An empty trial workspace is what they would be given.
- **Stage 3, one pull request, right after stage 2 for the 29 countries.** Google Takeout uses the same switch for its own one trial, so that trial is made in the same weeks. If it is not done by then, the code goes with it and Takeout stays shut until it is tried on a copy. Each caller of `isDoorOpenFor` then asks `doorState(door) === 'built'`.

## Order of the removal, and two traps

1. End the permission first, with "Stop" on the Long to Shorts page, then disconnect the channel. **While the switch is off, "Stop" answers "closed" (`atOpenDoor` in `google-actions.ts`)**, so the switch goes last.
2. For stage 2 use the product's own erasure on `/platform` (`0038`, `lib/org/erasure.ts`): it lets go of the consents, accounts, engine connection and clip files by the product's own doors, then erases the workspace and the account. It does not ask the switch. It needs `0038` on production.
3. Removing the engine connection deletes our rows only (`lib/engines/removal.ts`); nothing on the engine itself changes. So the reviewers' workflow is safe, and a workflow installed on the engine just for the trial would be left behind: install none, use the one that is there, and check the engine's workflow list before and after.
4. Run folders on the engine's disk are not the database's: delete the trial's by their run ids and look again.
5. Then `DOOR_TRIALS` is deleted from the Worker, not left empty.
6. Proof: no row of the trial's organization id in any table, no folder of its runs, no `DOOR_TRIALS` in the Worker, `git grep -i door_trials` empty after stage 3 (history and changelog aside), and the friend's Google Account lists no UwUMat9 under third-party connections.
