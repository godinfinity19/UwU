# Design principles

How a screen of UwUMat9 is judged. **Read this before you add or change anything a person sees:** a page, a component,
a colour, a movement, a sentence.

This file holds the taste and the reasons. The exact values live elsewhere, and that home wins:

| Question | Home |
| --- | --- |
| Tokens, materials, type steps, radii, springs, page recipes | `CLAUDE.md`, "CURRENT design contract, Liquid Glass v2", then the sections of "persimmon-on-paper" it still names |
| The values in force | `app/src/app/globals.css`, `app/tailwind.config.ts`, `app/src/components/ui/` |
| What the page has to contain | the owner's Miro board (ADR-110) and `docs/PRD.md` |
| The words on the page | `app/src/lib/messages.ts` (the product), `app/src/app/_site/content.ts` (what only the site says) |
| Who it is for, and what it may promise | `docs/PRODUCT.md` |

A principle changes by the owner's word and an ADR, and this file changes in the same commit.

## Principles

**1. One thing leads.** Each screen has one action that matters today, and it is the one filled control. Everything else
is quieter: glass, tonal, or behind "Customise" (ADR-211).

**2. Glass over a sky.** Panes are clear, the field behind them moves slowly, and nothing opaque comes between the two.
A pane inside a pane is a tile without blur, so two blurred layers is the most that ever stack (ADR-060, ADR-083).

**3. Legibility is measured on the pixels.** On clear glass a style value proves nothing. The `contrast` group of the
UI gate reads the painted result, and it decides. Words on glass are `ink-600` or darker (ADR-083).

**4. The accent is the logo's own.** Its gradient fills with ink on it, words take its pink deepened, and a colour named
after a brand is measured from the brand's file first (ADR-093). A state's colour goes on its mark, and the words stay
ink. No control is black (ADR-148).

**5. One stamp.** Every kind of surface has one edge and one corner wherever it is drawn (ADR-122). A new kind gets its
step and its line in `globals.css` before its first use. `app/src/test/stamp.test.ts` holds this.

**6. Movement answers or arrives.** One easing for what comes and goes, three springs for what a finger touched, and
stillness under reduced motion. The dashboard is quiet; the public site is a stage (ADR-088, ADR-122).

**7. Both languages are the first language.** Every page is right in Arabic and in English on the first byte, laid out
with logical properties, with one voice in each (ADR-057, ADR-079). A customer's own text is `dir="auto"`.

**8. The phone is a real screen.** The page is as wide as the window at 390 px, the dock replaces the rail, and nothing
is reachable by hover alone.

**9. Every state is designed.** Empty, loading, refused, waiting, locked, chosen, and read by a viewer who may not act.
Empty says what will be here and how to begin. Refused keeps what was typed. Emptiness is derived from real rows, never
drawn as a grid of zeroes (ADR-037).

**10. A window takes the other's place.** Opening one from another replaces it (ADR-149). Focus goes in, Escape brings
it back to the opener, and what is irreversible is held, while what is removed can be undone for five seconds
(ADR-124).

**11. A control is named by what it shows.** Visible words are the accessible name; extra context is `sr-only`. The
keyboard reaches all of it in the order the eye reads.

**12. Short words, whole sentences.** Say what happens, to whom, and what to press. No long dashes in the site's
sentences, no emoji, no vendor of ours, no class name (ADR-087). `app/src/test/copy-rules.test.ts` holds the languages
apart.

**13. A borrowed idea is rebuilt here.** A reference component is redrawn by hand with its numbers kept beside it, and
never installed (ADR-124). A logo is the company's own file, never redrawn (`CL-131`).

## Defaults we overrule

What a capable designer or model reaches for, and what we do.

| The usual reach | Here |
| --- | --- |
| Offer dark mode | Light is the only theme |
| A black primary button | The logo's gradient with ink words, or a glass capsule (ADR-148) |
| Fade a glass panel in with `opacity` | Animate `--reveal`: opacity above glass turns the blur off (ADR-089) |
| Load framer-motion lazily to save weight | It loads with the page; the late bundle left entrances invisible (ADR-072) |
| `scroll-snap`, or a wheel handler that jumps by section | Free scrolling. The owner removed it by name (ADR-088) |
| Scale the site up on a large screen | Its own size, with more sky around it (ADR-090) |
| `rounded-[14px]`, `text-lg`, a spacing step from memory | The named steps. A class outside our scales writes no CSS while every other check stays green |
| `<select>`, a date input, a delete button with "Are you sure?" | `SpringSelect`, `WheelPicker`, `UndoButton`, and `HoldButton` for what cannot be undone |
| `useId`, `useReducedMotion` from framer-motion | `useSteadyId` (ADR-217), `useReduce` |
| `aria-label` on a button that has words | The words, plus `sr-only` context |
| A dialog on top of a dialog | One window that changes |
| Icons from a library, a logo set in type | Drawn here; the company's official file |
| A success toast written in advance | The server's answer |
| Test at 1440 in English and call it done | Both languages, four widths, both ends of the data |

## How a change is judged

1. **Look at it.** A screenshot of its preview page (`app/src/app/design-preview/[page]`, served with
   `UWU_DESIGN_PREVIEW=1`) in Arabic and English, empty and active, at 1440 and at 390, beside the page it replaces.
2. **Run the check that can fail for this change:** `node scripts/check-dead-classes.mjs` after any class,
   `npm run ui:check` in `app/` after any interface change (`UI_CHECK_ONLY` narrows it while you work), with its
   `contrast` and `dialogs` groups before a deploy is asked for (`ME-200`).
3. **Zero findings is the bar.** It is our own bar and never a claim of WCAG conformance.
4. **What a customer will read or see needs the owner's word,** and so does removing an effect that they asked for by
   name.
