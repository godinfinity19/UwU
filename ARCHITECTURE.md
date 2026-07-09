# ARCHITECTURE

High-level design, layer boundaries, and data flow. Keep this current — if the
structure changes, this file changes in the same commit (Constitution §11).

## Goals
Clean, extensible, self-documenting. Every external dependency is swappable behind
an interface. Business logic never depends on a framework, an SDK, or a vendor.

## Layers (dependencies point inward)
```
        ┌──────────────────────────────────────────────┐
        │  UI (Next.js App Router: pages, components)    │   ← presentation
        └───────────────┬──────────────────────────────┘
                        │ calls
        ┌───────────────▼──────────────────────────────┐
        │  Application / Services (use-cases)            │   ← orchestration
        │  depends on PORTS (interfaces), never adapters │
        └───────────────┬──────────────────────────────┘
                        │ uses
        ┌───────────────▼──────────────────────────────┐
        │  Domain (entities, value objects, pure logic)  │   ← zero framework deps
        └───────────────▲──────────────────────────────┘
                        │ implements ports
        ┌───────────────┴──────────────────────────────┐
        │  Infrastructure / Adapters (DB, AI, storage,   │   ← the only door out
        │  n8n, platform SDKs) + validated config        │
        └────────────────────────────────────────────────┘
```
- **UI → Application → Domain.** UI never imports infrastructure.
- **Application depends on Ports** (interfaces). Concrete **Adapters** are injected at the composition root, never imported by application/domain code.
- **Domain is pure** and has no imports from frameworks or vendors.

## Ports & adapters (hexagonal)
Each external capability is a **port** (interface) with one or more **adapters**:

| Capability        | Port (example)      | Adapter(s) (example)                     |
|-------------------|---------------------|------------------------------------------|
| Persistence       | `ContentRepository` | `DrizzleContentRepository` (Postgres)    |
| LLM               | `LlmProvider`       | `OpenAiLlmProvider`, `AnthropicLlmProvider` |
| Media generation  | `MediaGenerator`    | `HiggsfieldMediaGenerator`               |
| Object storage    | `AssetStorage`      | `S3AssetStorage`                         |
| Automation        | `WorkflowRunner`    | `N8nWorkflowRunner`                       |

Adding a provider = implement the port + register it. No business logic changes
(Open/Closed). Failover (e.g. LLM provider A → B) is a composite adapter, not an
`if` in a service.

## Configuration
- One **validated config module** (`infrastructure/config`) parses `process.env`
  with `zod` at startup and exports a typed object. Business code reads config from
  there, never `process.env` directly (Constitution §A1). Fail fast on missing/invalid env.

## Data flow (typical content pipeline)
```
UI action ─▶ Application use-case ─▶ Domain rules
                     │
                     ├─▶ LlmProvider port      → generate script/prompt
                     ├─▶ MediaGenerator port   → produce image/video
                     ├─▶ AssetStorage port     → persist assets
                     ├─▶ ContentRepository port → persist state
                     └─▶ WorkflowRunner port    → trigger n8n automation
```
Every arrow crossing out of the core goes through a port. Inputs are zod-validated
at the boundary; errors are typed and surfaced (never swallowed).

## Planned stack (intent — installed in the build session)
- **Next.js** (App Router) + **TypeScript strict**
- **zod** for boundary validation
- **Vitest** for tests
- DB/ORM, auth, and provider SDKs: chosen in Phase 1/3 (see ROADMAP backlog + DECISIONS).

## Rules of thumb
- If you're importing an SDK outside `infrastructure/adapters/*`, stop — add a port.
- If a service has a growing `switch` over providers/strategies, replace it with composition.
- If two features reach into each other's internals, route through the public barrel instead.
