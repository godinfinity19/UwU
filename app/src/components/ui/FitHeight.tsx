'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import { cn } from '@/lib/cn';

/**
 * ── A box as tall as what it holds, that glides when that changes (ADR-122) ──
 *
 * A window's steps are not the same height: a step with three fields under one with twelve left the window tall and
 * its one action far below empty paper. The inner box is measured (a `ResizeObserver`, so a field that grows, a
 * section that unfolds and a step that swaps are all seen), and the outer one is given that height in pixels, which
 * CSS can glide between (`.fit-height`); `auto` cannot be glided to. Until the first measure the box is simply as
 * tall as its content, so nothing moves as it mounts. Under less motion the stylesheet makes the glide instant.
 */
export function FitHeight({ children, className }: { children: ReactNode; className?: string }) {
  const inner = useRef<HTMLDivElement | null>(null);
  const [height, setHeight] = useState<number | null>(null);

  useLayoutEffect(() => {
    const element = inner.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const read = (): void => setHeight(element.offsetHeight);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={cn('fit-height', className)} style={height === null ? undefined : { height }}>
      <div ref={inner}>{children}</div>
    </div>
  );
}
