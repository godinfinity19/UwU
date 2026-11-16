import { cn } from '@/lib/cn';
import { PLATFORM_REGISTRY, platformState, type SocialPlatformId } from '@/lib/publishing/platforms';

/**
 * A platform's mark: its initial, as an engine's is until its logo file is in the project (a logo is never
 * redrawn by hand, `W-38`). Decorative: the platform's name is written beside it. One mark for the Publishing
 * page and the setup window, so a platform looks the same wherever it is named.
 */
export function PlatformMark({ id, size = 'md' }: { id: SocialPlatformId; size?: 'md' | 'sm' }) {
  const soon = platformState(id) === 'soon';
  return (
    <span
      aria-hidden
      data-contrast="logo"
      className={cn(
        'grid shrink-0 place-items-center rounded-in border border-ink-150 bg-white/80 font-bold leading-none',
        size === 'md' ? 'h-11 w-11 text-stat' : 'h-9 w-9 text-lead',
      )}
    >
      <span className={soon ? 'text-ink-300' : 'brand-mark-ink'}>{PLATFORM_REGISTRY[id].name.slice(0, 1)}</span>
    </span>
  );
}
