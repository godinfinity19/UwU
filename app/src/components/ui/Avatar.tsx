import { cn } from '@/lib/cn';
import { initialOf } from '@/lib/text';

/* Extracted from components/shell/Topbar.tsx during the design transplant.
   `_site/Features.tsx` needed exactly this 14-line atom and nothing else, which
   dragged the whole Topbar — and through it the demo store — into the landing
   page's import closure. It depends on nothing beyond `cn` and `lib/text`, so it
   belongs here: the landing page now has no shell dependency at all. */

const AVATAR_FILL = ['bg-series-1', 'bg-series-2', 'bg-series-3', 'bg-series-4', 'bg-series-5'] as const;

export function Avatar({ name, size = 30 }: { name: string; size?: number }) {
  /* Deterministic tint from the name — the same person is the same colour on
     every screen, and nobody has to upload anything to have an identity. */
  const hash = [...name].reduce((a, ch) => a + ch.charCodeAt(0), 0);
  /* The initial is painted, not written (CLAUDE.md, "a control is named by what it
     shows"): the name sits beside the avatar, so the letter is decoration — no
     text node for a screen reader, voice control or the contrast check to read. */
  return (
    <span
      style={{ width: size, height: size }}
      className={cn('grid shrink-0 place-items-center rounded-full text-white', AVATAR_FILL[hash % 5])}
      aria-hidden
    >
      <span data-initial={initialOf(name)} className="text-xs font-semibold before:content-[attr(data-initial)]" />
    </span>
  );
}
