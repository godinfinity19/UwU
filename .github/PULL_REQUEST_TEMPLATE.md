<!--
Keep this short. A template nobody fills in is worse than no template, because a
box ticked out of habit reads as a check that was performed.
-->

## What changed, and why

<!-- One paragraph. The "why" is the part a reviewer cannot reconstruct from the diff. -->

## How it was verified

<!--
Name what you actually ran and what it said. "Tested locally" is not a
verification; `npm run typecheck && npm run build` passing is.
-->

- [ ] `npm run typecheck`
- [ ] `npm run lint`
- [ ] `npm run build`
- [ ] `node scripts/check-dead-classes.mjs` on the build above — **required for any UI change.**
      `tailwind.config.ts` replaces Tailwind's scales, so a class outside a
      replaced scale emits zero CSS while typecheck, lint and build all stay
      green (ADR-036). This script is the only gate that catches it. It never
      builds, and it refuses a build older than its sources (ADR-137).

## Secrets

- [ ] No real credential is in the diff — not in code, not in a comment, not in
      a fixture, not in a test, and not in a committed `.env`.
- [ ] If a real value was ever pasted anywhere during this work, it is listed in
      `docs/OWNER_TASKS.md` for rotation. **A secret that left the machine is
      burned whether or not it was committed.**

## The memory loop (CLAUDE.md §0)

<!-- A change that leaves all of these untouched is incomplete by definition. -->

- [ ] `CHANGELOG.md` — under `[Unreleased]`
- [ ] `ROADMAP.md` — Done log / current focus
- [ ] `ISSUES.md` — closed what this fixes, added what it found
- [ ] `DECISIONS.md` — an ADR, if this made an architectural choice

## Production impact

<!--
Delete this section if the change is repo-only. Fill it in if it touches
docker-compose, Traefik labels, the media-worker, migrations, or deploy scripts.
-->

- Requires a migration: <!-- yes/no — and the owner applies it, never CI -->
- Requires an env change on the server: <!-- yes/no, which keys -->
- Rollback plan: <!-- what to run if this is wrong in production -->
