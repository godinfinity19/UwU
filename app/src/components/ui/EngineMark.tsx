import type { CSSProperties } from 'react';

import { cn } from '@/lib/cn';
import { ENGINE_REGISTRY, type EngineId } from '@/lib/engines/registry';

import { ENGINE_GLYPHS } from './engine-glyphs';

/**
 * An engine's mark, with no box around it (ADR-090, the owner's call on
 * 2026-10-25): the engine's own logo as a solid shape, filled with the logo's salmon (ADR-093)
 * (`.engine-glyph` in globals.css), once its vector file is in
 * `public/brand/engines/` and named in `ENGINE_GLYPHS`; until then the engine's
 * initial, set in the deep pink. Shared by the dashboard and the public site so
 * the same engine wears the same mark on both. `muted` is the not-built look:
 * the same shape in a quiet ink. Decorative: the engine's name is always
 * written beside it.
 */
export function EngineMark({ id, muted = false, size = 40 }: { id: EngineId; muted?: boolean; size?: number }) {
  const glyph = ENGINE_GLYPHS[id];
  const box: CSSProperties = { width: size, height: size };
  if (glyph) {
    return (
      <span
        aria-hidden
        data-contrast="logo"
        style={{ ...box, '--glyph': `url(${glyph})` } as CSSProperties}
        className={cn('engine-glyph shrink-0', muted && 'engine-glyph-muted')}
      />
    );
  }
  return (
    <span
      aria-hidden
      /* a brand mark: WCAG 1.4.3 sets no contrast for a logotype, and the contrast check skips it */
      data-contrast="logo"
      style={{ ...box, fontSize: Math.round(size * 0.78) }}
      className="grid shrink-0 place-items-center font-bold leading-none"
    >
      <span className={muted ? 'text-ink-300' : 'brand-mark-ink'}>{ENGINE_REGISTRY[id].name.slice(0, 1).toUpperCase()}</span>
    </span>
  );
}
