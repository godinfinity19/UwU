# `components/vendor/` — third-party components land here, and only here

Anything pulled in with `npx shadcn add` (or copied from Aceternity, Magic UI,
react-bits, HyperUI …) is written to this folder. Nothing else in the app writes
here, and nothing here is hand-authored.

## Why the incoming folder is separate from `components/ui/`

Three reasons, and the third is the one that would have caused real damage.

1. **Provenance stays visible.** A file in `ui/` is ours and follows the
   constitution. A file here arrived from outside and has not been through the
   adaptation below yet. Mixing them makes "did we write this?" unanswerable.

2. **Updates are safe.** Re-running `shadcn add` overwrites its own files. If
   they shared a folder with ours, an update would be a coin flip.

3. **⚠️ THE FILESYSTEM IS CASE-INSENSITIVE HERE.** `fsutil` confirms it, and git
   is configured `core.ignorecase=true`. shadcn writes lower-case names —
   `button.tsx`, `card.tsx`, `form.tsx`, `avatar.tsx`, `calendar.tsx`,
   `drawer.tsx` — and `components/ui/` already contains `Button.tsx`, `Card.tsx`,
   `Form.tsx`, `Avatar.tsx`, `Calendar.tsx`, `Drawer.tsx`. On Windows those are
   **the same path**. Pointing the CLI at `ui/` would have silently overwritten
   six of our own components with somebody else's, and git would have shown it
   as a modification rather than as a replacement.

## Before this folder existed, `npx shadcn add` was destructive here

The config claimed to be set up and nothing had ever been installed through it.
Running it as configured would have done three separate kinds of damage:

- **`cssVariables: true`** told the CLI to write a full `neutral` palette into
  `globals.css` **on top of the persimmon-on-paper token block**. Now `false`.
- Its init codemod writes `card`, `background`, `foreground`, `primary` … into
  `theme.extend.colors`. **`card` is the exact name `tailwind.config.ts`
  documents as forbidden**: `fontSize.card` (13.5px) and `colors.card` both
  generate `.text-card`, Tailwind emits `textColor` after `fontSize`, so the
  colour wins and every canonical `text-card` silently loses its size.
- The folder collision above.

## The adaptation every incoming component goes through

A pasted component **renders wrong here even when it renders**, because
`tailwind.config.ts` REPLACES Tailwind's `colors`, `spacing`, `fontSize`,
`borderRadius` and `letterSpacing` scales rather than extending them. Measured on
shadcn's own `card`: of twelve classes, **three emit zero CSS** and two shift
size.

1. **Colours.** 15 of shadcn's 16 standard colour classes emit **nothing** here:
   `bg-background` `text-foreground` `bg-primary` `text-primary-foreground`
   `bg-secondary` `text-muted-foreground` `bg-accent` `bg-popover`
   `text-popover-foreground` `bg-destructive` `border-input` `ring-ring`
   `bg-card` `text-card-foreground` `ring-offset-background`. The one that *does*
   emit — `bg-muted` — is worse: it paints a mid-grey **body-text ink** as a
   surface. Map them:

   | incoming | ours |
   |---|---|
   | `bg-background` | `bg-paper` |
   | `bg-card` / `bg-popover` | `bg-white` |
   | `text-foreground` | `text-ink-900` |
   | `text-muted-foreground` | `text-ink-500` |
   | `bg-primary` | `bg-brand-500` |
   | `text-primary` | `text-brand-600` |
   | `bg-muted` / `bg-accent` | `bg-ink-50` |
   | `border-input` / `border-border` | `border-ink-150` |
   | `bg-destructive` | `bg-critical-ink` |
   | `ring-ring` | `ring-brand-500` |

2. **Direction.** `ml/mr → ms/me`, `pl/pr → ps/pe`, `left/right → start/end`,
   `text-left → text-start`, and any chevron gets `ltr:rotate-180`. This app is
   RTL; the classes above render, just mirrored — which is worse than blank.

3. **Size.** `text-sm` is **11.5px** here (upstream 14px) and `text-base` is
   15px. Use the named ladder instead: `text-body` `text-card` `text-sub`
   `text-lead`.

4. **Theme.** Delete every `dark:` variant. This product is light-only by
   contract; they are dead weight that implies a theme that does not exist.

5. **Motion.** `animate-in` / `fade-in-0` / `zoom-in-95` come from
   `tailwindcss-animate`, which is **deliberately not installed**: `framer-motion`
   is already here, is used in 33 files, and expresses the same thing better. Port
   the animation rather than adding a second motion system.

6. **Copy and states.** Real Modern Standard Arabic — never Lorem, never Egyptian
   colloquial — and every state the component can be in: default, loading, empty,
   error, disabled, focus, selected.

## The gate

`node scripts/check-dead-classes.mjs` after every import. It is the only
automated check that catches a class emitting zero CSS, because `tsc`, `next
lint` and `next build` all stay green while it happens. It does **not** cover
custom `@layer components` classes or class names built from a variable — assert
those against the built stylesheet by hand.
