/**
 * Where a tour's two pieces go (`Tour.tsx`): the lit area around a part of the page, and the note beside it.
 * Plain numbers in, plain numbers out, so the placing is tested without a browser.
 */

export type Box = { readonly top: number; readonly left: number; readonly width: number; readonly height: number };
export type Viewport = { readonly width: number; readonly height: number };
export type Placed = { readonly position: 'fixed'; readonly top: number; readonly left: number; readonly width: number };

/** The air between a part and the edge of its light. */
const AIR_PX = 8;
/** How far the note sits from the lit area. */
const GAP_PX = 14;
/** How close the note may come to the window's edges. */
const MARGIN_PX = 16;
/** The note's width, before a narrow window narrows it. */
const NOTE_WIDTH_PX = 360;

const clamp = (value: number, low: number, high: number): number => Math.min(Math.max(value, low), Math.max(low, high));

/** The lit area: the part with a little air around it, never past the window. */
export function litBox(part: Box, viewport: Viewport): Box {
  const top = Math.max(0, part.top - AIR_PX);
  const left = Math.max(0, part.left - AIR_PX);
  const right = Math.min(viewport.width, part.left + part.width + AIR_PX);
  const bottom = Math.min(viewport.height, part.top + part.height + AIR_PX);
  return { top, left, width: Math.max(0, right - left), height: Math.max(0, bottom - top) };
}

/**
 * The note's place: under the lit area when it fits there, above it when only that side holds it, and on the
 * side with more room when neither does; its start on the area's start (its end on the area's end in a
 * right-to-left page), narrowed to the window and kept inside it.
 */
export function placeNote(lit: Box, viewport: Viewport, noteHeight: number, dir: 'ltr' | 'rtl'): Placed {
  const width = Math.max(0, Math.min(NOTE_WIDTH_PX, viewport.width - 2 * MARGIN_PX));
  const roomBelow = viewport.height - (lit.top + lit.height) - GAP_PX - MARGIN_PX;
  const roomAbove = lit.top - GAP_PX - MARGIN_PX;
  const below = roomBelow >= noteHeight || roomBelow >= roomAbove;
  const wanted = below ? lit.top + lit.height + GAP_PX : lit.top - GAP_PX - noteHeight;
  const start = dir === 'rtl' ? lit.left + lit.width - width : lit.left;
  return {
    position: 'fixed',
    top: clamp(wanted, MARGIN_PX, viewport.height - MARGIN_PX - noteHeight),
    left: clamp(start, MARGIN_PX, viewport.width - MARGIN_PX - width),
    width,
  };
}
