# STOP ③ — Close the isolation holes

> **Status, 2026-10-22 (added at merge time):** §0 and §1 are done (ADR-050…052;
> `CL-19`, `CL-20`). §2–§3 are not, and cannot be proved until an `n8n` host exists
> (`ISSUES.md` `INF-9`). The branch named below was merged into `main` on 2026-10-22.

> Branch `phase0-security`. Reference docs already in the repo:
> `PHASE0-CH2-CH3-DESIGN.en.md` (your own design — follow it) ·
> `PHASE0-LOGIC-SPEC.md` (before/after, **line numbers stale by ~+33, re-measure**) ·
> `SESSION-BRIEF.md` · `SESSION-LOG.md`
>
> **Respond in English.** Append to `SESSION-LOG.md` before you stop.

---

## §0 · Record the AI architecture as ADRs — **do this before touching `build-unified.mjs`**

A process failure on the planning side, stated plainly so it is not repeated:

Fifteen decisions about the AI architecture were settled with the owner over several
sessions. They were written into a **planning document** and into an external journal.
**None of them reached `DECISIONS.md`.** A decision that lives only in a plan is
advisory; the executor has no reason to treat it as binding, and it dies when the plan
is superseded.

The consequence was concrete: STOP2 §5 told you to pin `gemini-2.5-flash` inside
`build-unified.mjs`. Nothing in the binding register said *that call is leaving this
workflow entirely*, so there was no architectural reason to question the instruction.
You refused it on a measurement (404), which was right — but the instruction was
**wrong before the 404**, and nothing in the repo could have told you.

**Write three ADRs now. They are settled; you are recording them, not deciding them.**

### ADR — Two AI paths, both ours, separated at the seam

Today there is **one** Gemini call, in `build-unified.mjs`, doing moment-selection and
caption in a single request, on the customer's workflow, with our key. That is the old
wiring and it conflates two products.

| | **Clip writer** | **Dashboard assistant** |
|---|---|---|
| input | transcript text | a user sentence |
| where it runs | **our platform**, not the customer's server | our platform |
| who reaches it | every customer | **subscribers only** |
| call shape | one call per video | many calls per conversation |

**Why the customer's server stops calling a model at all:** it ends the "whose API key"
question permanently, and it is the difference between selling a service and handing
over a workflow that can be taken and run without us.

**Consequence for Chapters 2 and 3 (this session):** the Gemini node in
`build-unified.mjs` is **scheduled for removal**. Do not harden it, do not refactor it,
do not pin its model. Leave it exactly as it is. Note in the ADR that
`gemini-flash-latest` currently resolves to `gemini-3.6-flash` (`W-13`) and that
pinning is deferred until the call moves — pinning a call that is about to be deleted
is work thrown away.

### ADR — The assistant is a gated capability, not a chat window

- Model: **`gemini-2.5-flash-lite`, paid tier.** Cost is ~0.3 EGP per user per month
  against a 500 EGP subscription — the tier is not chosen for price.
- **Subscribers only, and the reason is security, not pricing.** The assistant holds
  write tools. A free trial account with an agent that can execute is an open door for
  anyone with a throwaway email. Gating it binds every write to someone who paid, i.e.
  someone identifiable.
- **Three layers:** buttons (no model call at all, covers most intents) → a small model
  for routing → a larger model only for genuinely open questions. The cost driver was
  never model size, it was call count.
- **Free users see "available with a subscription", never a dead control.** The existing
  `<Capable>` / `NotBuilt` pattern on `/assistant` is the precedent — follow it.
- **Quota is measured in tokens, not messages**, and its purpose is runaway loops and
  abuse, not cost. Buttons keep working at 100% — the customer loses free-form chat,
  not function.

### ADR — The clip writer takes a time budget, not a character budget

`build-unified.mjs` truncates the transcript with `.slice(0, 12000)` while telling the
model the video's full duration and asking it to choose within `[0, dur]`. The model
therefore sees roughly the first ~13 minutes of any video and is asked about all of it.
It either picks only from the opening or invents a timestamp for text it never saw —
and the run reports success either way. Registered as `BUG-2`.

**Replacement:** a **one-hour ceiling**, enforced at intake, **rejecting loudly** with a
named error. A silent truncation becomes an explicit refusal, and cost per job becomes
knowable in advance. Not implemented this session — recorded so nothing is built that
assumes the character cap is permanent.

---

## §1 · `getn8n.mjs` — fix before any key rotation

This one file now blocks **three** separate rotations:

1. **`SEC-27`** — it decrypts and prints two live credentials to stdout:
   ```js
   console.log('N8N_API_KEY='   + decrypt(r.api_key_ciphertext))
   console.log('SHARED_SECRET=' + decrypt(r.secret_ciphertext))
   ```
   Every run burns both into shell history, terminal scrollback and any screenshot.
   **Rotating either is pointless while this stands.**
2. **`SEC-12`** — it parses `v1` ciphertext only (4 parts). `v2.<keyId>` has 5.
   The first `TOKEN_ENCRYPTION_KEY` rotation therefore **breaks deployment silently**.

**Required:**
- Write to a file with mode `600`, print the **path** only. Same treatment `deploy.sh`
  already received in `fe5b8b5` — reuse that shape, do not invent a second one.
- Parse both `v1` and `v2.<keyId>`. An unrecognised envelope **throws with the version
  it saw** — it does not fall through to a v1 attempt.
- **Verify by running it.** Paste the output and show no secret in it.
- Then tell the owner, in the report, that both credentials must be rotated **after**
  this fix and not before.

---

## §2 · Chapter 3 — short-lived tickets (`SEC-13`) · additive

Follow your own design in `PHASE0-CH2-CH3-DESIGN.en.md`. Non-negotiables:

- The ticket is **bound to `(orgId, clipId, platform)`**. An unbound ticket is a
  short-lived universal key, which is worse than the problem.
- Store a **hash**, never the ticket. Otherwise the secret moved from n8n's log into
  our table.
- Redemption is **atomic** — a single conditional update returning the row. Two
  concurrent redemptions must not both succeed.
- **Both** conditions expire it: single use **and** wall-clock.
- Rejection is a **named error** plus a visible clip state. Never a silent skip.
- Remove `platformToken` from **all six sites**, not the webhook body alone —
  the `Guard` node and each per-platform guard re-emit it into their own stored output.

**Proof required:** run a real publish, then open the execution and search every node
for the token. Screenshot. Then prove reuse, expiry, and cross-org rejection.

---

## §3 · Chapter 2 — remove the universal key (`SEC-14` · `SEC-15` · `SEC-16` · `SEC-24` · `SEC-26`)

**Order inside the window matters. `SEC-24` first.**

`SEC-24` is the deepest of these: `Get clip` reads without an `org_id` predicate, and
`Guard` then takes `orgId` **from the row it just read**. The system establishes tenant
identity by asking the data it is being attacked with. Removing the universal key does
not close it — the filter is simply absent. Close the filter first, then the key.

1. **`SEC-24`** — org identity comes from the **authenticated per-org secret**, never
   from a row. Every read and every update carries an `org_id` predicate. Out-of-tenant
   returns `404`, not `403` — do not confirm the existence of another tenant's resource.
2. **`SEC-14`** — the 15 nodes collapse to **7 internal endpoints**. n8n stops speaking
   PostgREST; it speaks to the dashboard, which writes with a bounded role.
3. **`SEC-15`** — narrow. The key feeds one fallback storage path used only when R2 is
   unset. **Prefer deleting the fallback** and making a missing R2 config fail loudly at
   boot, rather than silently degrading to a path that carries a universal key.
4. **`SEC-16`** — `orgId` becomes part of the storage key and the working directory.
   ⚠️ **Migration plan before the switch.** Read from both during the transition, write
   only to the new shape, delete the old after verification.
5. **`SEC-26`** — `ORG` and `CHANNEL_ID` come from the request or a connection row.
   Add a guard that fails the build if a literal tenant UUID reappears.

### Strangler Fig — required, not optional

Build the endpoints beside the old calls. Move **one** node — start with
`Mark source done`, the least dangerous — verify, watch for 24h. Then `posts` (five
nodes, one operation), then `clips`, then `source_videos`. Delete the credential last.
Each cutover behind a flag, so rollback is config and not a deploy.

**One activation window, one workflow reinstall — but the blast radius of any single
step is one node.**

### Proof required — by execution, not by reading

- Text search across everything that ships to a customer server ⇒ **zero** hits for the
  universal key.
- **Two orgs. A writes; B's rows are untouched.** Run it.
- **Two orgs clip the same YouTube URL** ⇒ two separate objects, neither readable by
  the other. This is the one that was theoretical and is now not: trials are to run on
  our server, so tenants share the bucket.
- Node conversion count stated against the register's 15.

---

## §4 · Out of scope — say so if you are tempted

- **No Sentry.** It captures request bodies; `SEC-13` is still open until §2 lands.
- **No Gemini pin, no Gemini refactor.** That call is leaving (§0).
- **No `BUG-2` implementation.** Recorded only.
- **`BUG-1` and `SEC-4`** — only if the window is already open in that file and the
  change is small. Otherwise defer to STOP ④ and say so.

---

## §5 · Report

Standard sections, plus:

6. **Isolation proof** — the two-org write test and the same-URL collision test, as
   command output, not description.
7. **Graph findings** — per the standing rule. Chapters 2 and 3 touch the most connected
   file in the repository; the hyperedges around the publish path are the point.
8. **Node conversion table** — each of the 15, its new endpoint, its cutover commit.
9. **Rotation impact** — after `getn8n.mjs` is fixed, which credentials become safe to
   rotate, and in what order.
10. **What you did not do, and why.**

---

> If the code differs from any document here — **say so and stop.**
> Do not assume. Do not fix silently. Do not report "done" without evidence.
