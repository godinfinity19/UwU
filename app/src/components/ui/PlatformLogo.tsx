import Image from 'next/image';

import { cn } from '@/lib/cn';
import { brandOf } from '@/lib/platforms/brand';
import { markOf } from '@/lib/platforms/marks';
import { PLATFORM_REGISTRY, type SocialPlatformId } from '@/lib/publishing/platforms';

/**
 * ── A platform's logo, wherever one is drawn (the owner's word of 2026-11-18) ──
 *
 * The platform's own file, as its owner publishes it (`lib/platforms/brand.ts`), on the ground that file is meant
 * for (white, or Snap's yellow under its Ghost); a platform no workflow page themes is drawn inline from its owner's own
 * mark (`lib/platforms/marks.ts`, ADR-135); one with neither wears its initial, since a logo is never redrawn by hand
 * (ISSUES `W-38`). The caller sizes and shapes the box. One component for the Publishing page, the Customise window and the
 * publish window, so a platform looks the same wherever it is named. Decorative: the platform's name is written beside
 * it, or the control that holds it is named.
 */
export function PlatformLogo({
  id,
  box,
  greys = false,
  quiet = false,
}: {
  id: SocialPlatformId;
  /** the box's size and shape, as classes (`size-8 rounded-full`) */
  box: string;
  /** lets a row grey the logo while its account is off (`.platform-logo`) */
  greys?: boolean;
  /** a platform not built yet: its mark or its initial is drawn faint on white */
  quiet?: boolean;
}) {
  const brand = brandOf(id);
  if (brand) {
    // the grey is laid on the logo with its ground, so Snap's yellow greys with its Ghost
    return (
      <span aria-hidden data-contrast="logo" className={cn('grid place-items-center overflow-hidden', greys && 'platform-logo', box)} style={{ background: brand.ground }}>
        <Image src={brand.logo} alt="" width={brand.width} height={brand.height} unoptimized draggable={false} className="size-[56%] object-contain" />
      </span>
    );
  }
  const mark = markOf(id);
  if (mark) {
    return (
      <span
        aria-hidden
        data-contrast="logo"
        className={cn('grid place-items-center overflow-hidden', greys && 'platform-logo', quiet && 'bg-white text-ink-300', box)}
        style={quiet ? undefined : { background: mark.ground }}
      >
        <svg viewBox={mark.viewBox} focusable="false" className="size-[56%]">
          <path d={mark.path} fill={quiet ? 'currentColor' : mark.color} />
        </svg>
      </span>
    );
  }
  return (
    <span aria-hidden data-contrast="logo" className={cn('grid place-items-center bg-white font-bold leading-none', greys && 'platform-logo', box)}>
      <span className={quiet ? 'text-ink-300' : 'brand-mark-ink'}>{PLATFORM_REGISTRY[id].name.slice(0, 1)}</span>
    </span>
  );
}

/** A platform's name as its owner writes it: its brand's, or the registry's for one with no file yet. */
export const platformNameOf = (id: SocialPlatformId): string => brandOf(id)?.name ?? PLATFORM_REGISTRY[id].name;

/** The ink an account's marks take: its platform's, or the product's own for one with no file yet. */
export const platformInkOf = (id: SocialPlatformId): string => brandOf(id)?.ink ?? 'var(--ink-900)';
