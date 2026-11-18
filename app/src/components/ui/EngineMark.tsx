import Image from 'next/image';
import type { CSSProperties } from 'react';

import { cn } from '@/lib/cn';
import { ENGINE_REGISTRY, type EngineId } from '@/lib/engines/registry';

import { ENGINE_GLYPHS } from './engine-glyphs';

/**
 * An engine's mark, with no box around it (ADR-090): the engine's own logo in its own colours (the owner's word of
 * 2026-11-18, ADR-124), drawn inline from `ENGINE_GLYPHS`, or its official raster file at its own size; an engine with
 * neither wears its initial in the deep pink. Shared by the dashboard and the public site so the same engine wears the
 * same mark on both. `muted` is the not-built look: the same mark, quieter, so its colours stay its own. Decorative: the
 * engine's name is always written beside it.
 */
export function EngineMark({ id, muted = false, size = 40 }: { id: EngineId; muted?: boolean; size?: number }) {
  const glyph = ENGINE_GLYPHS[id];
  const box: CSSProperties = { width: size, height: size };
  const quiet = muted ? 'opacity-60' : undefined;

  if (glyph?.kind === 'vector') {
    return (
      <svg
        aria-hidden
        /* a brand mark: WCAG 1.4.3 sets no contrast for a logotype, and the contrast check skips it */
        data-contrast="logo"
        viewBox={glyph.viewBox}
        style={{ ...box, color: glyph.color }}
        className={cn('shrink-0', quiet)}
      >
        <path fill="currentColor" d={glyph.path} />
      </svg>
    );
  }

  if (glyph?.kind === 'raster') {
    return (
      <span aria-hidden data-contrast="logo" style={box} className={cn('grid shrink-0 place-items-center', quiet)}>
        <Image src={glyph.src} alt="" width={glyph.size} height={glyph.size} unoptimized draggable={false} />
      </span>
    );
  }

  return (
    <span
      aria-hidden
      data-contrast="logo"
      style={{ ...box, fontSize: Math.round(size * 0.78) }}
      className="grid shrink-0 place-items-center font-bold leading-none"
    >
      <span className={muted ? 'text-ink-300' : 'brand-mark-ink'}>{ENGINE_REGISTRY[id].name.slice(0, 1).toUpperCase()}</span>
    </span>
  );
}
