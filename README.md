# ZAC ERP — Short-Form Video Automation ERP/CRM + AI Agent

> ⚠️ **Early scaffolding.** This repository currently contains only the engineering
> governance and tooling. The application is scaffolded in a later session (Phase 1).

## What is this?
A platform to run a short-form video content operation end to end:
- **ERP/CRM core** — clients, projects, content pipelines.
- **AI agent** — plans and generates media (scripts, prompts, images, videos, voices).
- **n8n automation** — orchestrates the full pipeline.

See **[ARCHITECTURE.md](./ARCHITECTURE.md)** for the design and **[ROADMAP.md](./ROADMAP.md)** for the plan.

## Project governance (read these)
- **[CLAUDE.md](./CLAUDE.md)** — the engineering constitution (rules every session follows).
- **[ROADMAP.md](./ROADMAP.md)** — living plan, progress, lessons learned.
- **[DECISIONS.md](./DECISIONS.md)** — architecture decision records.
- **[CONVENTIONS.md](./CONVENTIONS.md)** — code style & structure.
- **[CHANGELOG.md](./CHANGELOG.md)** — what changed, when.

## Getting started
> Full setup lands with the Phase 1 scaffold. For now:

```bash
# Requires Node 20 (see .nvmrc) and pnpm (see package.json > packageManager)
pnpm install        # installs dev tooling (once dependencies are added in Phase 1)
cp .env.example .env # then fill values — never commit .env
```

Scripts (via `pnpm <script>` or `make <target>`): `setup`, `dev`, `lint`, `format`, `typecheck`, `test`.

## Status
Phase 0 (governance) complete. Next: **Phase 1 — Foundation & Scaffold**.
