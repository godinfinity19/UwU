# Chapters 3 + 2 — combined design for a single activation window

> **Design only. Nothing here is implemented.** It is written to be approved or
> rejected before any code exists, because these two chapters rewrite the same
> call sites and shipping them separately would mean reinstalling the unified
> workflow twice — and the workflow's n8n id churns on every reinstall.
>
> Register ids used here are **`ISSUES.md`'s**, not the plan's. The plan wrote
> its own `SEC-10..13` without consulting the register and they collide with
> different entries. Mapping: plan `SEC-12` → **SEC-13**, plan `SEC-10/11` →
> **SEC-14/15**, plan `SEC-13` → **SEC-16**.

---

## 0. Why one window

Chapter 3 is **additive** — it inserts a ticket exchange in front of the token.
Chapter 2 is **substitutive** — it removes a credential and replaces every write
path. Both edit `n8n/workflows/build-unified.mjs`, both change what the
media-worker receives, and both require the workflow to be reinstalled.

Doing 3 then 2 as separate releases means two reinstalls, two verification
passes against a live pipeline, and a window in between where the code is half
migrated. Doing them together means one reinstall and one rollback point.

**Order within the window: 3 first, then 2.** Chapter 3 makes n8n stop *seeing*
tokens; Chapter 2 makes n8n stop *holding* the database key. Doing 3 first means
that if the window has to be aborted midway, the highest-value leak (a 60-day
token sitting in execution history) is already closed.

---

## 1. Verified starting state

Every line below was re-read this session, not taken from the plan.

| Claim | Verified |
|---|---|
| `platformToken` passed inside `jsonBody` | `build-unified.mjs` **668, 759, 861, 951, 1034** — exact match with the plan |
| n8n persists node inputs/outputs | execution history is on; a 60-day Facebook page token is therefore readable for two months |
| `RF Supabase` credential is the universal key | `creds.mjs:23-30` injects `SB_SECRET` as **both** `apikey` and `Bearer` |
| used in 13+ nodes | via `CRED.supa` (`build-unified.mjs:42`) |
| worker holds a service key | `server.mjs:68`, used at `:313-314`, injected by `deploy.sh` |
| storage keys have no org prefix | `server.mjs:198` `const id = meta.id` (a **YouTube video id**) → R2 key `${id}/clip_${idx}.mp4` (`:386`), work dir `DATA/<videoId>` (`:201`) |

> ⚠️ The plan cited `:165`, `:353`, `:168` for the last row. Those were correct
> **before** Chapter 4; my edits shifted `server.mjs` by a uniform **+33 lines**.
> The offset is consistent across all three, which is itself confirmation that
> the plan measured the real file.

---

## 2. Chapter 3 — the token stops travelling through n8n

### The problem in one sentence

n8n is a logging system that we hand production access tokens to.

### Design: a short-lived, bound, single-use ticket

1. **n8n never receives a token.** The dashboard sends an **opaque ticket**
   instead of `platformToken`.
2. **The ticket is bound to `(orgId, clipId, platform)`.** This binding is not
   optional decoration — without it the ticket is simply a short-lived universal
   key, which is a smaller version of the problem being fixed.
3. **The media-worker redeems it server-side**, calling the dashboard to
   exchange ticket → real token. n8n logs the ticket; the worker does not log
   bodies. The token therefore only ever exists where nothing writes it down.
4. **Single use and time-boxed.** Consumed on first redemption, and expired by
   clock regardless. Seconds, not minutes.
5. **Failure is named, never silent.** An expired or already-consumed ticket
   produces a specific error on the clip's status — not a skipped publish that
   looks like nothing happened.

### Shape

- New table `publish_tickets`: `id` (opaque random), `org_id`, `clip_id`,
  `platform`, `expires_at`, `consumed_at`. **Owner-applied migration.**
- Dashboard mints on publish dispatch; the five `jsonBody` sites send
  `ticket` where they currently send `token`.
- New internal endpoint redeems: verifies not expired, not consumed, and that
  `(org, clip, platform)` matches; marks consumed **before** returning the token
  (consume-then-return, so a crash cannot leave a reusable ticket).

### Verification (must be run, not reasoned about)

- Perform a real publish, then **open n8n's execution history and search for the
  token** — it must not be there. Attach the search result.
- **Replay the same ticket** → rejected. Attach the output.
- **Cross-org**: a ticket minted for org A must not redeem a token for org B.
- Expire a ticket deliberately → the clip shows a named failure, not silence.

---

## 3. Chapter 2 — the universal key stops existing on client soil

### The problem in one sentence

The credential that bypasses every RLS policy for every tenant is installed on
machines we are about to hand to customers.

This is the chapter that BYO makes non-negotiable. Today the blast radius is one
owner. The day a second customer's server runs this stack, `SB_SECRET` on their
box is a key to *everyone's* data.

### Design

1. **n8n stops writing to Supabase.** All 13+ nodes collapse to **one internal
   dashboard endpoint**, authenticated by an **org-scoped** secret. The
   dashboard performs the write with the privilege it already has, applying the
   org check it already owns.
2. **The media-worker does the same.** `SUPABASE_SERVICE_KEY` is removed;
   uploads and row updates go through the same endpoint.
3. **Org prefix becomes mandatory (SEC-16).** `orgId` enters the storage key and
   the working directory. Nobody reads outside their own prefix. Two orgs
   clipping the same public YouTube video currently collide **literally** — same
   R2 key, same working directory.
   ⚠️ **Existing objects use the old scheme. A migration plan for them is part
   of this chapter, not an afterthought.**
4. **Zero `service_role` in anything that ships to a client server.**

### Verification (the most important in the phase)

- **Text search everything deployed to a client server** → zero hits for the
  universal key.
- **A real isolation test, by execution not by reading**: create two orgs, prove
  a write by A cannot touch B's data.
- **A real collision test**: both orgs clip the **same YouTube URL** → two
  separate objects, neither visible to the other.
- **Count the converted write paths** and reconcile against the 13+ found.

---

## 4. BUG-1 — fold into the same window

`app/src/app/api/cron/publish-due/route.ts:87` deletes the intent row as soon as
`res.ok`. But `res.ok` means **n8n accepted the request**, not that the platform
published. If the workflow dies after acceptance, the intent is gone and no
`published` row is written — **the post vanishes without a trace.**

Design: no deletion before a **confirmed** publish. The row moves to
`publishing`, and is deleted only when real confirmation arrives; a timeout
without confirmation is a **visible `failed`**, never a disappearance.

Fix **SEC-4** in the same touch — the same file queries with the admin client
*before* verifying the secret (line 41 before 54-56), and a wrong secret gets
`200` instead of `401`.

**Verify:** kill the workflow deliberately after acceptance → the post shows as
failed. It must not disappear.

---

## 5. What I need from the owner before any of this starts

1. **Approval of this design** — it is the gate the plan sets.
2. **The `publish_tickets` migration applied** (Chapter 3 cannot start without it).
3. **A decision on the storage migration** for existing R2 objects: rewrite keys
   in place, dual-read during a transition, or accept the loss of old clips
   (they expire after 10 days anyway, which may make this cheap).
4. **A maintenance window**, because the workflow is reinstalled once and its
   n8n id churns.
