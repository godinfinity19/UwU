# AI Agent

> **Status: not built.** This file was a Phase-3 stub that named ports which do
> not exist anywhere in the code (`LlmProvider`, `MediaGenerator`,
> `AssetStorage` are aspirational names from the original architecture sketch —
> MASTER_OVERVIEW §10.6 verified they have no implementation). They are recorded
> here as *intent only*; do not import-hunt for them.

## What actually exists today (2026-08-26)

- The only AI call in production is **Gemini inside the n8n workflow**
  (`n8n/workflows/build-unified.mjs`): moment selection + captions in one
  request, model alias `gemini-flash-latest`.
- `/assistant` is a real page whose controls surface real Server Actions or an
  explicit "not built" note — there is no model-backed chat yet.

## Where it is going (settled — DECISIONS.md is binding)

1. **Two AI paths, both ours** — the clip writer moves off the customer's n8n
   onto our platform; the Gemini node in `build-unified.mjs` is scheduled for
   deletion. Do not harden, refactor, or pin it.
2. **The assistant is a gated capability, not a chat window** — subscribers
   only (security reason: it holds write tools), three layers (buttons → small
   routing model → large model for open questions), quota counted in tokens.
3. **The clip writer takes a time budget, not a character budget** — one-hour
   intake ceiling replacing the silent `.slice(0, 12000)` (`BUG-2`).

Provider adapters will be added behind interfaces when Phase 3 starts
(Constitution §A2). Until then this page stays honestly short.
