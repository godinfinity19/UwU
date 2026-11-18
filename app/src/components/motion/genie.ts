import { genieClock, genieQuads, leadsDown, stripCount, warpOf, type Matrix3d, type Point } from '@/lib/genie';

/**
 * ── The genie, played on the page (the owner's order of 2026-11-17, smoothed on 2026-11-18) ──
 *
 * The window is drawn as horizontal strips in a layer of its own above everything, inert and hidden from assistive
 * technology: the strips are a picture of the window, never a second one. Each strip is a box as tall as its band,
 * holding a copy of the window moved up so the band shows, and the box is warped onto its piece of the funnel on
 * every frame the screen draws (`lib/genie.ts`): the exact warp each time, because a browser left to draw between
 * two projective matrices decomposes them and throws the strips off the funnel. Only `transform` changes, so each
 * frame is a composite, never a layout. The copies carry no blur (`.genie-strip`): a dozen blurred panes stacked
 * would cost the frame rate for a difference no eye catches in half a second. Opening hides the real window until
 * its picture has unfolded; closing lets it go at once.
 *
 * What keeps it smooth (the owner found it too fast and catching, 2026-11-18; measured with
 * `scripts/genie-measure.mjs`). A whole copy of the window in every strip had the browser work out the look of every
 * part of it up to fourteen times before the first frame: half a second in which nothing moved, taken out of a
 * motion half a second long. A strip's copy now holds only what reaches into its band (`bandCopy`): a part that lays
 * its own content out apart from what is around it, and stands clear of the band, keeps its place and its size and
 * is left empty. A strip's box clips to its band, so the browser paints one window's worth of pixels in all. The
 * clock starts on the frame after the picture is first drawn, and the motion keeps a clock of its own
 * (`genieClock`): a frame that comes late moves the picture one step, never a jump, yet the motion never falls far
 * behind the clock on the wall, so it is not played in slow motion where frames are rare.
 */

/** A tenth slower than the 520 and 460 it was first given, at the owner's word. */
export const GENIE_OPEN_MS = 572;
export const GENIE_CLOSE_MS = 506;
/** Each strip reaches a hair past its band, so no seam shows between two strips. */
const SEAM_PX = 0.75;
/**
 * How far from its band a strip still keeps a part whole: what hangs out of a part by less than this (a check on a
 * logo, a ring round a face, a soft shadow) is drawn in every strip it reaches.
 */
const REACH_PX = 16;
/** What a picture never carries: a second dialog, tab or field of the same name would answer for the real one. */
const BARE = ['id', 'name', 'role', 'aria-modal'] as const;

export type GenieRun = { readonly finished: Promise<void>; readonly cancel: () => void };

const DONE: GenieRun = { finished: Promise.resolve(), cancel: () => undefined };

function matrixOf(warp: Matrix3d): string {
  return `matrix3d(${warp.map(String).join(',')})`;
}

/**
 * The window as it stands, measured once: where each shown part is, and which parts stand apart, laying their own
 * content out whatever is around them (a flex or grid item, a box that scrolls or clips, one placed by hand). Only
 * those may be left empty in a strip: a plain block's first line can push its own top edge down, and emptied it would
 * move everything under it.
 */
type Plan = { readonly rects: ReadonlyMap<Element, DOMRect>; readonly apart: ReadonlySet<Element> };

function planOf(panel: HTMLElement): Plan {
  const rects = new Map<Element, DOMRect>();
  const apart = new Set<Element>();
  const walk = (element: Element, item: boolean): void => {
    const style = getComputedStyle(element);
    const { display } = style;
    // nothing of a part that is not shown is drawn, nor of what it holds
    if (display === 'none') return;
    rects.set(element, element.getBoundingClientRect());
    const lays = display.includes('flex') || display.includes('grid');
    const own = lays || display === 'flow-root' || display === 'inline-block' || display.startsWith('table') || style.overflowY !== 'visible' || style.position === 'absolute' || style.position === 'fixed';
    if (display !== 'contents' && display !== 'inline' && (item || own)) apart.add(element);
    // a drawing is one part: kept whole or left empty whole
    if (element instanceof SVGElement) return;
    for (const child of element.children) walk(child, lays);
  };
  walk(panel, false);
  return { rects, apart };
}

/** A video's frame as it shows now, on a canvas as large as the video is shown: a copied video would load its file again. */
function stillOf(video: HTMLVideoElement, box: DOMRect): HTMLCanvasElement {
  const still = document.createElement('canvas');
  still.className = video.className;
  const scale = window.devicePixelRatio || 1;
  still.width = Math.max(1, Math.round(box.width * scale));
  still.height = Math.max(1, Math.round(box.height * scale));
  if (video.videoWidth > 0) {
    // the frame covers its box as the video does (`object-cover`): the middle of the wider side
    const fit = Math.max(still.width / video.videoWidth, still.height / video.videoHeight);
    const width = video.videoWidth * fit;
    const height = video.videoHeight * fit;
    still.getContext('2d')?.drawImage(video, (still.width - width) / 2, (still.height - height) / 2, width, height);
  }
  return still;
}

/** A box whose scroll has to be set once its copy is on the page. */
type Scrolled = { readonly copy: Element; readonly left: number; readonly top: number };

/**
 * A copy of the window for one strip: everything that reaches into the band between `top` and `bottom` (the screen's
 * own pixels), with its fields as typed and its videos as the frame they show; a part that stands apart and clear of
 * the band is copied empty, held at the size it has.
 */
function bandCopy(panel: HTMLElement, plan: Plan, top: number, bottom: number): { readonly copy: HTMLElement; readonly scrolled: readonly Scrolled[] } {
  const scrolled: Scrolled[] = [];
  const bare = (element: Element): void => {
    for (const attribute of BARE) element.removeAttribute(attribute);
  };
  const copyOf = (node: Element): Element => {
    const rect = plan.rects.get(node);
    if (node instanceof HTMLVideoElement && rect) return stillOf(node, rect);
    // a drawing whole, in one step
    const copy = node.cloneNode(node instanceof SVGElement && rect !== undefined) as Element;
    bare(copy);
    if (!rect) return copy;
    if (node instanceof SVGElement) {
      for (const inner of copy.querySelectorAll('[id]')) inner.removeAttribute('id');
      return copy;
    }
    const clear = rect.bottom < top - REACH_PX || rect.top > bottom + REACH_PX;
    if (clear && rect.width + rect.height > 0 && plan.apart.has(node) && copy instanceof HTMLElement) {
      // the size measured is the box with its edge, which is how every element here is sized (Tailwind's base)
      Object.assign(copy.style, {
        width: `${rect.width}px`,
        height: `${rect.height}px`,
        minWidth: '0',
        minHeight: '0',
        maxWidth: 'none',
        maxHeight: 'none',
        flex: 'none',
      });
      return copy;
    }
    for (const child of node.childNodes) {
      if (child instanceof Element) copy.append(copyOf(child));
      else if (child.nodeType === Node.TEXT_NODE) copy.append(child.cloneNode());
    }
    // after its options are in: a list's choice is one of them
    if (node instanceof HTMLInputElement && copy instanceof HTMLInputElement) {
      // a file field takes no value but an empty one (setting a name throws), and a picture needs none
      if (node.type !== 'file') copy.value = node.value;
      copy.checked = node.checked;
    } else if ((node instanceof HTMLTextAreaElement && copy instanceof HTMLTextAreaElement) || (node instanceof HTMLSelectElement && copy instanceof HTMLSelectElement)) {
      copy.value = node.value;
    }
    if (node.scrollTop !== 0 || node.scrollLeft !== 0) scrolled.push({ copy, left: node.scrollLeft, top: node.scrollTop });
    return copy;
  };
  return { copy: copyOf(panel) as HTMLElement, scrolled };
}

/** Where the window goes into, or comes out of: the middle of the button that opened it. */
export function pointOf(element: HTMLElement | null, box: DOMRect | null): Point {
  const rect = element?.isConnected ? element.getBoundingClientRect() : box;
  if (rect && rect.width + rect.height > 0) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  return { x: window.innerWidth / 2, y: window.innerHeight };
}

/** One strip: the box that is warped, and where its band lies in the box's own pixels. */
type Strip = { readonly box: HTMLElement; readonly top: number; readonly bottom: number; readonly origin: Point };

/**
 * Plays the genie on a window: `close` draws it into `target`, `open` brings it out of `target` while the real
 * window waits hidden. Nothing happens where the platform cannot animate, or where less motion is asked for.
 */
export function playGenie(panel: HTMLElement, target: Point, mode: 'open' | 'close'): GenieRun {
  const canAnimate = typeof requestAnimationFrame === 'function' && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rect = panel.getBoundingClientRect();
  if (!canAnimate || rect.width === 0 || rect.height === 0) return DONE;

  const layer = document.createElement('div');
  layer.className = 'genie-layer';
  layer.setAttribute('aria-hidden', 'true');
  layer.inert = true;
  const plan = planOf(panel);
  const count = stripCount(rect.height);
  const band = rect.height / count;
  const duration = mode === 'close' ? GENIE_CLOSE_MS : GENIE_OPEN_MS;

  // the seam a strip draws past its band goes on its wider side (`leadsDown`)
  const down = leadsDown(rect, target);
  const scrolled: Scrolled[] = [];
  const strips: Strip[] = Array.from({ length: count }, (_, i) => {
    const above = Math.max(0, i * band - (down && i > 0 ? SEAM_PX : 0));
    const below = Math.min(rect.height, (i + 1) * band + (!down && i < count - 1 ? SEAM_PX : 0));
    const made = bandCopy(panel, plan, rect.top + above, rect.top + below);
    scrolled.push(...made.scrolled);
    made.copy.classList.add('genie-strip');
    const box = document.createElement('div');
    Object.assign(box.style, {
      position: 'fixed',
      left: `${rect.left}px`,
      top: `${rect.top + above}px`,
      width: `${rect.width}px`,
      height: `${below - above}px`,
      // the box paints its own band and nothing else
      overflow: 'clip',
      contain: 'layout paint',
      transformOrigin: '0 0',
      willChange: 'transform',
    });
    Object.assign(made.copy.style, {
      position: 'absolute',
      left: '0',
      top: `${-above}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      maxWidth: 'none',
      maxHeight: 'none',
      margin: '0',
      transform: 'none',
    });
    box.append(made.copy);
    layer.append(box);
    // the band in the box's own pixels, and the box's corner on the screen: the warp is laid from there
    return { box, top: i * band - above, bottom: (i + 1) * band - above, origin: { x: rect.left, y: rect.top + above } };
  });
  document.body.append(layer);
  // every copy shows what the window showed where it had been scrolled
  for (const { copy, left, top } of scrolled) copy.scrollTo(left, top);

  /** Every strip on its piece of the funnel at `t` of the way into the button. */
  const draw = (t: number): void => {
    const quads = genieQuads(rect, target, count, t);
    strips.forEach((strip, i) => {
      const quad = quads[i];
      if (quad) strip.box.style.transform = matrixOf(warpOf(rect.width, strip.top, strip.bottom, quad, strip.origin));
    });
  };
  const progress = (elapsed: number): number => {
    const k = Math.min(1, elapsed / duration);
    return mode === 'close' ? k : 1 - k;
  };

  panel.classList.add('genie-hidden');
  draw(progress(0));
  let frame = 0;
  let done: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => {
    done = resolve;
  });
  const finish = (): void => {
    cancelAnimationFrame(frame);
    layer.remove();
    panel.classList.remove('genie-hidden');
    done();
  };
  let clock = genieClock.start(0);
  const tick = (now: number): void => {
    clock = genieClock.tick(clock, now);
    draw(progress(clock.elapsed));
    if (clock.elapsed < duration) frame = requestAnimationFrame(tick);
    else finish();
  };
  // the picture is drawn at rest first; the clock starts on the frame after, once it has been painted
  frame = requestAnimationFrame((painted) => {
    clock = genieClock.start(painted);
    frame = requestAnimationFrame(tick);
  });
  return { finished, cancel: finish };
}
