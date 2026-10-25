'use client';

import { useRef, type PointerEvent, type ReactNode } from 'react';

import { cn } from '@/lib/cn';

/**
 * A pointer-tracking highlight, done with custom properties instead of state.
 *
 * The whole component is a `<div>` and three `style.setProperty` calls. Nothing
 * here is a React state update, and that is the point: a card being swept by the
 * pointer would otherwise re-render on every `pointermove` — sixty times a second,
 * for every card under the cursor, with the section's whole subtree as collateral.
 * Writing `--sx`/`--sy` on the node hands the work to the compositor and React never
 * hears about it.
 *
 * `--sl` is the layer's opacity and it is raised on the *first move*, not on enter.
 * A card lit at `pointerenter` flashes a highlight at whatever the last coordinates
 * were — usually the middle, from the fallback — before jumping to the pointer. One
 * frame of wrongness is enough to look broken.
 *
 * Everything is CSS, so this is one of the few effects on the page that is fully
 * present under `prefers-reduced-motion`: a highlight that follows the pointer is a
 * response to a deliberate movement the visitor is already making, not autonomous
 * motion. The 240ms fade is a CSS transition, which `globals.css` clamps to 0.001ms
 * under the preference — so it appears instantly there instead of easing in.
 *
 * The paint itself lives in `.spotlight::after` in `globals.css` (white on glass,
 * fainter white on ink). A pseudo-element rather than a real child so it cannot
 * become a flex or grid item in whatever card it is dropped into.
 *
 * Give this element the pane's own material (`className="card …"`) rather than
 * wrapping a `<Card>` in it: the light sits at `z-index: -1` inside this element's
 * stacking context, so it only lands between fill and text when this element IS
 * the pane.
 */
export function Spotlight({
  children,
  className,
  tone = 'paper',
}: {
  children: ReactNode;
  className?: string;
  /** ink surfaces get a fainter light — full-strength white over ink-900 reads as a hole in the pane */
  tone?: 'paper' | 'ink';
}) {
  const ref = useRef<HTMLDivElement>(null);

  const move = (e: PointerEvent<HTMLDivElement>) => {
    const el = ref.current;
    if (!el) return;
    /* `currentTarget` is the wrapper itself; `target` could be any descendant, and
       measuring the descendant would put the light wherever a nested card starts */
    const r = el.getBoundingClientRect();
    /* the pointer and the box are in the window's pixels, the light is drawn in
       the element's own: on the public site's zoomed root (ADR-088) they differ */
    const zoom = 'currentCSSZoom' in el && typeof el.currentCSSZoom === 'number' && el.currentCSSZoom > 0 ? el.currentCSSZoom : 1;
    el.style.setProperty('--sx', `${(e.clientX - r.left) / zoom}px`);
    el.style.setProperty('--sy', `${(e.clientY - r.top) / zoom}px`);
    el.style.setProperty('--sl', '1');
  };

  const leave = () => {
    ref.current?.style.setProperty('--sl', '0');
  };

  return (
    <div
      ref={ref}
      onPointerMove={move}
      onPointerLeave={leave}
      /* `pointercancel` as well as `leave`: a touch that turns into a scroll fires
         cancel and never fires leave, which would strand a lit card behind the
         finger for the rest of the session */
      onPointerCancel={leave}
      className={cn(
        'relative isolate',
        tone === 'ink' ? 'spotlight spotlight-ink' : 'spotlight',
        className,
      )}
    >
      {children}
    </div>
  );
}
