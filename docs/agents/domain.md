# Domain Docs

How the engineering skills should consume this repo's domain documentation when exploring the codebase.

## Before exploring, read these

- **`docs/PRODUCT.md`, "The areas"**: the map. Open the document of the area you are about to explore; it names the area's folders, its borders and the decisions behind its rules.
- **`GLOSSARY.md`** at the repo root: the project's language.
- **`docs/adr/`**: ADRs about the domain model written by the engineering skills (`/domain-modeling`, reached through `/grill-with-docs` and `/improve-codebase-architecture`). The directory is created with the first one.
- **`DECISIONS.md`**: the project's decision log (ADR-001 onward), which the constitution (`CLAUDE.md` §0) keeps. Read the ADRs that touch the area you are about to work in.

If a file does not exist yet, **proceed silently**. Don't flag its absence; `/domain-modeling` creates it lazily when a term or decision is actually resolved.

## Where a new decision goes

- What a term means, or where one part of the domain ends and another begins: `docs/adr/NNNN-slug.md`, numbered from `0001`, in the format of the domain-modeling skill.
- An architectural or product choice (a port, a provider, a table, a page's behaviour, a rule every session must follow): an ADR in `DECISIONS.md` with the next free number from the banner of `ISSUES.md`, as `CLAUDE.md` §0 requires.
- A domain ADR that also changes architecture is written in `DECISIONS.md`, and the `docs/adr/` file links to it rather than repeating it.

## File structure

Single-context repo:

```
/
├── GLOSSARY.md
├── DECISIONS.md      ← the project's decision log
├── docs/adr/         ← domain-model decisions from the engineering skills
│   └── 0001-<slug>.md
└── app/
```

## Use the glossary's vocabulary

When your output names a domain concept (in an issue title, a refactor proposal, a hypothesis, a test name), use the term as defined in `GLOSSARY.md`. Don't drift to synonyms the glossary explicitly avoids.

If the concept you need isn't in the glossary yet, that's a signal: either you're inventing language the project doesn't use (reconsider) or there's a real gap (note it for `/domain-modeling`).

## Flag ADR conflicts

If your output contradicts an existing ADR in either place, surface it explicitly rather than silently overriding:

> _Contradicts ADR-0007 (event-sourced orders), but worth reopening because…_
