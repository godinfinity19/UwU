'use client';

import { cn } from '@/lib/cn';
import type { SocialPlatformId } from '@/lib/publishing/platforms';
import { Drawn } from '@/components/motion/Drawn';
import { Icon, type IconName } from '@/components/ui/Icon';
import { PlatformLogo } from '@/components/ui/PlatformLogo';

/**
 * ── Where something went, as its platforms' logos (the owner's word of 2026-12-05) ──
 *
 * The logos side by side, each laid half over the one before it with a white cut between them, and one mark beside
 * them that says how they stand: a check where it is up, a clock where it waits, a pencil where a draft waits to be
 * finished. Four logos at most; the rest is a count. Decorative: the control or the line that holds it names the
 * platforms in words, so a screen reader hears the names and never the pictures.
 */

const SHOWN = 4;

export type StackSize = 'sm' | 'md';
export type StackMark = 'up' | 'waits' | 'draft';

const LOGO: Record<StackSize, string> = { sm: 'size-5', md: 'size-6' };
/** half a logo: the next one covers exactly half of the one before it */
const OVERLAP: Record<StackSize, string> = { sm: '-ms-2.5', md: '-ms-3' };
const MARK_BOX: Record<StackSize, string> = { sm: 'size-4', md: 'size-5' };
const MARK_ICON: Record<StackSize, number> = { sm: 10, md: 12 };
const QUIET_MARK: Record<Exclude<StackMark, 'up'>, IconName> = { waits: 'clock', draft: 'edit' };

/**
 * `fresh` draws the check stroke by stroke: a mark that was there when the page opened is simply there, and only one
 * that arrives while the person watches is drawn in front of them.
 */
export function PlatformStack({
  platforms,
  size = 'md',
  mark,
  fresh = false,
  className,
}: {
  platforms: readonly SocialPlatformId[];
  size?: StackSize;
  mark?: StackMark;
  fresh?: boolean;
  className?: string;
}) {
  const shown = platforms.slice(0, SHOWN);
  const more = platforms.length - shown.length;
  return (
    <span aria-hidden className={cn('inline-flex shrink-0 items-center gap-1.5', className)}>
      <span className="inline-flex items-center">
        {shown.map((id, index) => (
          <span key={id} className={cn('relative rounded-full ring-2 ring-white', index > 0 && OVERLAP[size])}>
            <PlatformLogo id={id} box={cn(LOGO[size], 'rounded-full outline outline-1 -outline-offset-1 outline-black/10')} />
          </span>
        ))}
        {more > 0 ? (
          <span className={cn(LOGO[size], OVERLAP[size], 'relative grid place-items-center rounded-full bg-ink-100 text-mono font-semibold tabular-nums text-ink-700 ring-2 ring-white')}>
            +{more}
          </span>
        ) : null}
      </span>
      {mark === 'up' ? (
        <span className={cn(MARK_BOX[size], 'check-badge grid shrink-0 place-items-center rounded-full')}>
          {fresh ? <Drawn mark="check" size={MARK_ICON[size]} strokeWidth={3.25} /> : <Icon name="check" size={MARK_ICON[size]} strokeWidth={3.25} />}
        </span>
      ) : mark ? (
        <span className={cn(MARK_BOX[size], 'grid shrink-0 place-items-center rounded-full bg-white text-ink-700 shadow-hair ring-1 ring-ink-150')}>
          <Icon name={QUIET_MARK[mark]} size={MARK_ICON[size]} />
        </span>
      ) : null}
    </span>
  );
}
