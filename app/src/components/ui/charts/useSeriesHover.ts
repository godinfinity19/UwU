'use client';

import { useCallback, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';

/**
 * Hover readout for charts that live inside a clickable card.
 *
 * The listeners are meant to be spread on the CARD, not on the chart: the chart
 * itself stays `pointer-events-none` so the card's link overlay keeps receiving
 * clicks. The index is resolved from the chart's own bounding box, so the hit
 * area is the full card height above the plot — a much bigger target than the
 * 2px-wide mark it selects.
 */
export function useSeriesHover(count: number) {
  const ref = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState<number | null>(null);

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLElement>) => {
      const box = ref.current?.getBoundingClientRect();
      if (!box || box.width === 0 || count === 0) return;
      const t = (e.clientX - box.left) / box.width;
      if (t < -0.08 || t > 1.08) {
        setIndex(null);
        return;
      }
      const i = Math.min(count - 1, Math.max(0, Math.round(t * (count - 1))));
      setIndex(i);
    },
    [count],
  );

  const onPointerLeave = useCallback(() => setIndex(null), []);

  return { ref, index, onPointerMove, onPointerLeave };
}
