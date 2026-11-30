# design/ — the shelf between Penpot and the product

**This folder is walled off from the product on purpose (ADR-144). Read this page before anything in it.**

The owner designs pages by hand in Penpot: free canvas, boxes, sizes, order, places, effects. His drafts live in
Penpot and never here. This folder holds only what crosses from Penpot into the product: one brief per page, with
its status. A model that builds the product must never mistake a draft for a decision, so the rules below are
strict.

## Who reads what

- **A session that builds a page** reads `pages/<page>.md` only when its task names that page **and** the brief's
  first line says `status: approved`. The board that brief names is then the spec for that page.
- **Every other session ignores this folder.** A draft is not a spec: a page whose brief is not approved is not
  built, cited, copied or used as a reference for anything else.
- **No code reads it.** Nothing under `app/`, `scripts/` or `addons/` imports, reads or copies a file from here.

## A brief's status (the first line of every brief)

| status | meaning |
|---|---|
| `draft` | still being designed in Penpot. Not a spec. Not built. |
| `approved` | the owner said yes, on a date, in his own words (quoted in the brief). The named board is the spec. |
| `built` | shipped in the commit named in the brief. From then on the code is the truth and the brief is history. |

A brief changes status only at the owner's word, and the change is written with the date and his words.

## What a brief holds

```markdown
status: draft
# <page name>
- Penpot: project "UwUMat9 Design", file "<file>", board(s) "<board>" (names only, never a link that carries a key)
- Breakpoints drawn: desktop 1440 / tablet 768 / phone 390 (any not drawn is the builder's call, said to the owner)
- Languages: English drawn; Arabic mirrored by the code (logical properties), unless an Arabic board is named
- Where the design meets a project rule, each with the owner's answer:
  - <the rule> — <what the design does> — <his answer, dated>
- Approved: <date> — «<his words>»
- Built: <commit> (<pull request>)
```

## How an approved design becomes code

1. The building session reads the approved board through the Penpot connection (or an image the owner exports),
   and measures every box: size, place, spacing, type, colour, radius, shadow, blur, effect.
2. It builds with the project's own parts and tokens (`CLAUDE.md`, the design contract). A measured value never
   enters the code as an arbitrary value (`rounded-[18px]`, `mt-[37px]`, a hex in a class): it maps to an existing
   token, or a new token is added to the token block first, at the owner's yes.
3. Every place the design meets a project rule (a radius off the stamp, an opacity fade over glass, a colour outside
   the tokens, a hard-coded word instead of a key in `lib/messages.ts`) is put to the owner before the build and
   written in the brief. None is settled silently, in either direction.
4. The result is shown beside the board, at every breakpoint drawn, in both languages, before it is called done.

## What never comes here

- Penpot files, exports of drafts, or screenshots of work not approved.
- The Penpot MCP key, or any address that carries it. The connection is added on the owner's machine by him, and
  never to the project's `.mcp.json`, which every session in the project loads and git keeps.
- Code Penpot generates (its inspector's CSS, its exports): it is a measurement to read, never a source to paste.

## How the wall is kept

- **Outside `app/`:** Tailwind reads `app/src/**` only and TypeScript reads `app/src`, `scripts` and the config
  files, so nothing here is built, shipped or scanned for classes.
- **Out of the code graph:** `.graphifyignore` at the root lists `design/`.
- **Out of the tool list:** Penpot's tools exist only in a session where the owner's Penpot connection is switched
  on; a session that only builds never sees them.

## The Penpot side

One Penpot project, "UwUMat9 Design": a file "Library" holding the project's colours, type and radii (seeded from
`app/src/app/globals.css` and `app/tailwind.config.ts`, which stay the single source; the library is a copy for
drawing with, and the code wins where they differ), and one file per page.
