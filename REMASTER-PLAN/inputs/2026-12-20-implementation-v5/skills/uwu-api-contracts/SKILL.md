---
name: uwu-api-contracts
description: Apply to UwUMat9 TypeScript API routes, server actions, webhooks, socket events, payment intake and TypeScript to Rust wire contracts.
---

# Define a narrow, testable public boundary

1. Trace an existing endpoint through policy, use case, adapter and contract tests. Keep the project's external terminology. Distinguish trusted organization from the caller's claimed organization. Validate actor, role, target, object ownership, mode and action at the server, including direct invocation.
2. Parse external input as unknown. Bound bytes, counts, URL destinations, redirects, time and pagination. Reject unsupported versions and ambiguous input. Define stable error codes, request IDs and retry semantics. Never echo raw provider errors or secret-bearing URLs. Use the existing public API style. If a specification is useful, pin its supported OpenAPI version.
3. Verify signed callbacks before assigning identity. Use a persisted deduplication key and a request fingerprint. Persist the receipt and durable action together. A duplicate accepted event reuses the result. The same key with a different payload is a conflict. Distinguish stale status, retriable failure and unknown external effect.
4. Keep managed engine details out of backend projections, live payloads, export, search and direct user database views. Preserve authorized engine access for separately connected engines. Server-only filters are mandatory before serialization.
5. For cross-language changes, use the same valid and invalid fixtures in TypeScript and Rust. Include wrong organization, altered generation, expired actor, unknown fields, replay, cursor bounds, request loss and renamed enum. Expand compatibility before retiring an older schema.

Use the [OWASP REST checklist](https://cheatsheetseries.owasp.org/cheatsheets/REST_Security_Cheat_Sheet.html) and [OpenAPI specification](https://spec.openapis.org/oas/latest.html) where relevant. Show a fixture or a failing behavior for every new trust assumption.
