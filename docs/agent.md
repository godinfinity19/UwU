# AI Agent

> Stub. Filled in Phase 3. Documents how the agent plans and generates media,
> which ports it uses, and how providers are configured/swapped.

## Design intent
- The agent orchestrates use-cases; it talks to **ports** (`LlmProvider`, `MediaGenerator`, `AssetStorage`), never SDKs directly (Constitution §A2, ARCHITECTURE.md).
- Provider selection and failover are composition/config concerns, not `if` chains (§4).
- All model/provider config is validated and typed (§5).

## Capabilities (planned)
- Script/prompt generation, image/video/voice generation, iterative refinement.

## Providers
_Defined in Phase 3 (see ROADMAP + DECISIONS)._
