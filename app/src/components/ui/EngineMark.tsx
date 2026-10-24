import { cn } from '@/lib/cn';
import { ENGINE_REGISTRY, type EngineId } from '@/lib/engines/registry';

/**
 * A monogram for each engine — one grid, no third-party marks to license.
 * Shared by the dashboard's Engines page and the public site so the same
 * engine wears the same mark on both; `muted` is the not-built look.
 */
export function EngineMark({ id, muted = false, size = 40 }: { id: EngineId; muted?: boolean; size?: number }) {
  const letter = ENGINE_REGISTRY[id].name.slice(0, 1).toUpperCase();
  return (
    <span
      aria-hidden
      /* a brand mark: WCAG 1.4.3 sets no contrast for a logotype, and the contrast check skips it */
      data-contrast="logo"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.4) }}
      className={cn(
        'grid shrink-0 place-items-center rounded-card font-semibold shadow-hair',
        muted ? 'bg-white/60 text-ink-400' : 'bg-ink-900 text-white',
      )}
    >
      {letter}
    </span>
  );
}
