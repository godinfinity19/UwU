'use client';

import { useCallback, useLayoutEffect, useState, type CSSProperties, type RefObject } from 'react';

/**
 * Panels that hang under a bar — the activity panel, the dashboard's phone
 * menu, the site's phone links — are portalled to `<body>` and placed here.
 *
 * Inside the bar they could not be glass: a bar with `backdrop-filter` is the
 * backdrop root of everything in it, so a `.sheet` nested in it blurred only
 * the bar's own paint, and the page's words showed through it sharp, under 82%
 * white (the design contract's "a pane inside a pane" — ADR-060). Out of the
 * bar, their blur reaches the page again.
 */

/** How far a hanging panel sits below what it hangs from. */
const GAP_PX = 8;
/** How close a hanging panel may come to the window's edges. */
const MARGIN_PX = 16;
/** Above the sticky bars (z-40), below dialogs (z-60). */
const PANEL_Z = 50;

export type HangOptions = {
  /** the panel's width, before the window narrows it */
  readonly width: number;
  readonly dir: 'ltr' | 'rtl';
  /** the window's width */
  readonly viewport: number;
};

/**
 * Fixed coordinates for a panel hanging under `rect`: just below it, its
 * inline end on the anchor's inline end (right in English, left in Arabic),
 * narrowed to the window and kept inside it.
 */
export function hangBelow(rect: Pick<DOMRect, 'left' | 'right' | 'bottom'>, { width, dir, viewport }: HangOptions): CSSProperties {
  const fitted = Math.max(0, Math.min(width, viewport - 2 * MARGIN_PX));
  const start = dir === 'rtl' ? rect.left : rect.right - fitted;
  const left = Math.max(MARGIN_PX, Math.min(start, viewport - MARGIN_PX - fitted));
  return { position: 'fixed', top: rect.bottom + GAP_PX, left, width: fitted, zIndex: PANEL_Z };
}

/** Fixed coordinates for a panel as wide as the bar it hangs under. */
export function hangUnder(rect: Pick<DOMRect, 'left' | 'width' | 'bottom'>): CSSProperties {
  return { position: 'fixed', top: rect.bottom + GAP_PX, left: rect.left, width: rect.width, zIndex: PANEL_Z };
}

/** The direction the page is laid out in, read when a panel is placed. */
export function pageDirection(): 'ltr' | 'rtl' {
  return document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr';
}

/**
 * The anchor's box while `open` — measured before paint, and again on every
 * resize and scroll (any scroller: the capture listener hears them all), so a
 * hanging panel follows its bar. `null` while closed.
 */
export function useAnchorRect(anchor: RefObject<HTMLElement | null>, open: boolean): DOMRect | null {
  const [rect, setRect] = useState<DOMRect | null>(null);
  const measure = useCallback(() => {
    setRect(anchor.current?.getBoundingClientRect() ?? null);
  }, [anchor]);

  useLayoutEffect(() => {
    if (!open) {
      setRect(null);
      return;
    }
    measure();
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [open, measure]);

  return rect;
}
