# CONVENTIONS

Code style, naming, structure, and patterns. Enforced by ESLint + Prettier +
commitlint. When in doubt, match the surrounding code and keep it boring.

## Language & tooling
- **TypeScript strict** everywhere. No `any` — use `unknown` + narrowing.
- **Prettier** owns formatting (no semicolons, single quotes, 100 col, 2-space indent). Do not hand-format.
- **ESLint** owns correctness rules. Do not disable a rule inline without a `// reason:` comment.

## Naming
- **Files:** `kebab-case.ts` (`content-pipeline.service.ts`). React components: `PascalCase.tsx`.
- **Types/interfaces/classes/enums:** `PascalCase`. No `I`-prefix on interfaces.
- **Variables/functions:** `camelCase`. Functions are **verbs** (`generateScript`, `syncClient`).
- **Booleans:** `is/has/can/should` (`isReady`, `hasAccess`).
- **Collections:** plural (`clients`, `contentItems`).
- **Constants:** `UPPER_SNAKE_CASE` for true module-level constants; no magic numbers/strings inline.
- **Ports (interfaces):** name by capability (`ContentRepository`, `LlmProvider`, `MediaGenerator`). **Adapters:** `<Impl><Port>` (`DrizzleContentRepository`, `HiggsfieldMediaGenerator`).

## Structure (feature-based + layered)
```
src/
  features/<feature>/         # self-contained; public surface via index.ts
    domain/                   # entities, value objects, pure logic (no framework imports)
    application/              # services/use-cases; orchestrate domain + ports
    ports/                    # interfaces for external deps
    ui/                       # components, pages (never import infrastructure)
    index.ts                  # public API barrel
  infrastructure/
    adapters/                 # concrete implementations of ports (SDKs live ONLY here)
    config/                   # zod-validated env/config
  shared/                     # cross-feature utilities, types, errors
```
- **Dependency direction points inward:** `ui → application → domain`; `application` depends on `ports`, never on `adapters`. Wiring happens at the composition root.
- One feature = one folder with a barrel. Cross-feature access goes through the barrel only.

## Functions & files
- Function ≤ ~40 lines, one responsibility. File ≤ ~300–400 lines. Split when exceeded.
- Public functions: explicit return types + a short doc comment (purpose, params, returns).
- Side effects (I/O, network) at the edges; keep core logic pure.

## Errors
- Throw typed errors (extend a shared `AppError`), never bare strings. Wrap external calls.
- Never swallow: no empty `catch`. Log detail server-side; return friendly messages to users.

## Validation
- Validate every boundary input with `zod` (API bodies, query params, env, external API responses).
- Parse, don't validate-then-cast: derive types from schemas (`z.infer`).

## Imports
- Use path alias `@/*` for internal imports. Group: node builtins → external → internal (`@/…`) → relative. (Auto-ordered by ESLint.)

## Commits (Conventional Commits)
```
<type>(<optional scope>): <subject>

<optional body — the why>
```
- Types: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `style`, `ci`, `build`, `revert`.
- Subject: imperative, lower-case, no trailing period. Small, atomic commits.
- Examples: `feat(crm): add client entity and repository port` · `docs: seed architecture overview`.

## Tests
- Co-locate as `*.test.ts` next to the unit, or under `__tests__/` for integration.
- Name tests by behavior: `it('rejects a content item with no title')`.
- Test the contract, not internals. A feature is not done without passing tests.
