import { cn } from '@/lib/cn';
import { platformState, type SocialPlatformId } from '@/lib/publishing/platforms';
import { PlatformLogo } from '@/components/ui/PlatformLogo';

/**
 * A platform's mark as a square tile: its own logo where its file is in the project, its initial until then
 * (`PlatformLogo`). Decorative: the platform's name is written beside it. One mark for the Publishing page and the
 * Customise window, so a platform looks the same wherever it is named.
 */
export function PlatformMark({ id, size = 'md' }: { id: SocialPlatformId; size?: 'md' | 'sm' }) {
  return (
    <PlatformLogo
      id={id}
      quiet={platformState(id) === 'soon'}
      box={cn('shrink-0 rounded-in border border-ink-150', size === 'md' ? 'size-11 text-stat' : 'size-9 text-lead')}
    />
  );
}
