'use client';

import { useInView } from 'framer-motion';
import { useLayoutEffect, useRef, type AnimationEvent } from 'react';

import { cn } from '@/lib/cn';
import { Icon, type IconName } from '@/components/ui/Icon';

const SIZE = {
  sm: { box: 'h-9 w-9 rounded-in', icon: 16 },
  md: { box: 'h-11 w-11 rounded-xl', icon: 20 },
  lg: { box: 'h-14 w-14 rounded-card', icon: 24 },
} as const;

const TONE = {
  /** the usual tile: clear glass, the accent's ink */
  brand: 'icon-tile-brand',
  /** where the tile must lead, on a light pane */
  ink: 'icon-tile-ink',
  /** on an ink pane: a lighter glass, the accent's lift */
  onInk: 'icon-tile-on-ink',
  /** something not built: dashed, quiet */
  muted: 'icon-tile-muted',
} as const;

/** one unit past the stroke's end, so the dash covers a closed shape with no seam */
const DASH_OVERRUN = 1;

/**
 * An icon on its own pane, with the site's one icon effect (ADR-084): the glyph
 * draws itself once as its block arrives, and again when the card it sits in is
 * hovered, while a sheen crosses the pane (`.icon-tile` in globals.css). A card
 * that holds one adds `group` so the whole card is the hover target.
 * Decorative: the words beside it name the thing.
 *
 * Each stroke's length is measured when the tile first comes into view, where it
 * is surely rendered, and handed to the stylesheet as `--len`, with its place in
 * the glyph as `--stroke` (a later stroke starts a little later, so the glyph is
 * drawn in the order it is read, ADR-090); then `data-drawn` starts the draw. All
 * of it is written on the element, not rendered, so nothing re-renders and the
 * icon is whole until the measure lands. `pathLength` was the first try: it
 * leaves a seam where a closed stroke's dash ends (ISSUES `ME-34`).
 */
export function IconTile({ name, size = 'md', tone = 'brand', className }: { name: IconName; size?: keyof typeof SIZE; tone?: keyof typeof TONE; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const lastStroke = useRef<Element | null>(null);
  const seen = useInView(ref, { once: true, margin: '0px 0px -10% 0px' });

  // before paint, so the draw starts on the frame the tile is seen, with no flash of the whole icon first
  useLayoutEffect(() => {
    const tile = ref.current;
    if (!seen || !tile) return;
    let stroke = 0;
    for (const shape of tile.querySelectorAll('svg > *')) {
      if (!(shape instanceof SVGGeometryElement)) continue;
      const length = shape.getTotalLength();
      if (length <= 0) continue;
      shape.style.setProperty('--len', String(Math.ceil(length) + DASH_OVERRUN));
      shape.style.setProperty('--stroke', String(stroke));
      stroke += 1;
      lastStroke.current = shape;
    }
    tile.dataset.drawn = 'in';
  }, [seen]);

  // the first draw is over once its last stroke is: from here only a hover draws it again
  const settle = (event: AnimationEvent<HTMLSpanElement>) => {
    if (event.target !== lastStroke.current) return;
    event.currentTarget.dataset.drawn = 'done';
  };

  return (
    <span ref={ref} aria-hidden onAnimationEnd={settle} className={cn('icon-tile shrink-0', SIZE[size].box, TONE[tone], className)}>
      <Icon name={name} size={SIZE[size].icon} className="icon-draw relative" />
    </span>
  );
}
