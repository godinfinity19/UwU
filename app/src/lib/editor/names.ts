/**
 * ── The writer's key: the platform's own, never a customer's (ADR-150) ────────
 *
 * One model answers in the editor's seat for every organisation, on the platform's own account: a customer is never
 * asked for a key and never pays a model's provider (the owner's word of 2026-12-05). Today the seat is Gemini, and its
 * key is the Worker secret named here: a key of a Google Cloud project with billing on, because that paid tier is where
 * Google does not use what it is sent to improve its products, and the only tier its image model is offered on. The
 * owner sets it himself (`docs/OWNER_TASKS.md` د-٦١). Read by `lib/env.ts` on the server; no screen names it.
 *
 * A name of its own rather than Google's `GEMINI_API_KEY`: Google's command-line tools sign in with that one, and a
 * developer's own key in a shell must never become the platform's by accident (the reason ADR-092 gave the batch key a
 * name of its own).
 */
export const EDITOR_KEY_NAME = 'EDITOR_GEMINI_KEY';
