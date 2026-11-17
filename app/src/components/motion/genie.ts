import { genieQuads, leadsDown, stripCount, warpOf, type Matrix3d, type Point } from '@/lib/genie';

/**
 * ── The genie, played on the page (the owner's order of 2026-11-17) ──────────
 *
 * The window is cloned once per strip into a layer of its own above everything, inert and hidden from assistive
 * technology: the clones are a picture of the window, never a second one. Each clone is cut to its band once and
 * warped onto its piece of the funnel on every frame the screen draws (`lib/genie.ts`): the exact warp each time,
 * because a browser left to draw between two projective matrices decomposes them and throws the strips off the
 * funnel. Only `transform` changes, so each frame is a composite, never a layout. The clones carry no blur
 * (`.genie-strip`): a dozen blurred panes stacked would cost the frame rate for a difference no eye catches in half
 * a second. Opening hides the real window until its picture has unfolded; closing lets it go at once.
 */

export const GENIE_OPEN_MS = 520;
export const GENIE_CLOSE_MS = 460;
/** Each strip reaches a hair past its band, so no seam shows between two strips. */
const SEAM_PX = 0.75;

export type GenieRun = { readonly finished: Promise<void>; readonly cancel: () => void };

const DONE: GenieRun = { finished: Promise.resolve(), cancel: () => undefined };

function matrixOf(warp: Matrix3d): string {
  return `matrix3d(${warp.map(String).join(',')})`;
}

/** The scroll offsets of a window's boxes, by their place in it, so every clone shows what the window showed. */
function scrolledBoxes(panel: HTMLElement): readonly { index: number; top: number; left: number }[] {
  return [...panel.querySelectorAll('*')].flatMap((element, index) =>
    element.scrollTop !== 0 || element.scrollLeft !== 0 ? [{ index, top: element.scrollTop, left: element.scrollLeft }] : [],
  );
}

/** A video's frame as a picture, so a clone shows it without loading the video again; null before it shows one. */
function frameOf(video: HTMLVideoElement): string | null {
  if (video.videoWidth === 0) return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')?.drawImage(video, 0, 0);
    return canvas.toDataURL('image/jpeg', 0.7);
  } catch {
    // a frame the page may not read: the clone shows the box without it
    return null;
  }
}

/** The window as a picture: no ids or names (two of either break the real one), its fields as typed, its videos as frames. */
function pictureOf(panel: HTMLElement): HTMLElement {
  const copy = panel.cloneNode(true) as HTMLElement;
  // a picture carries no ids, names or roles: a second dialog, tab or field of the same name would answer for the real one
  for (const element of [copy, ...copy.querySelectorAll('[id], [name], [role], [aria-modal]')]) {
    for (const attribute of ['id', 'name', 'role', 'aria-modal']) element.removeAttribute(attribute);
  }
  const fields = panel.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select');
  const copies = copy.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select');
  fields.forEach((field, i) => {
    const twin = copies[i];
    // a file field takes no value but an empty one (setting a name throws), and a picture needs none
    if (!twin || (field instanceof HTMLInputElement && field.type === 'file')) return;
    twin.value = field.value;
    if (field instanceof HTMLInputElement && twin instanceof HTMLInputElement) twin.checked = field.checked;
  });
  const videos = panel.querySelectorAll('video');
  copy.querySelectorAll('video').forEach((twin, i) => {
    const still = document.createElement('img');
    still.alt = '';
    still.className = twin.className;
    const source = videos[i];
    const frame = source ? frameOf(source) : null;
    if (frame) still.src = frame;
    twin.replaceWith(still);
  });
  return copy;
}

/** Where the window goes into, or comes out of: the middle of the button that opened it. */
export function pointOf(element: HTMLElement | null, box: DOMRect | null): Point {
  const rect = element?.isConnected ? element.getBoundingClientRect() : box;
  if (rect && rect.width + rect.height > 0) return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
  return { x: window.innerWidth / 2, y: window.innerHeight };
}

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
  const picture = pictureOf(panel);
  const scrolled = scrolledBoxes(panel);
  const count = stripCount(rect.height);
  const band = rect.height / count;
  const origin = { x: rect.left, y: rect.top };
  const duration = mode === 'close' ? GENIE_CLOSE_MS : GENIE_OPEN_MS;

  // the seam a strip draws past its band goes on its wider side (`leadsDown`)
  const down = leadsDown(rect, target);
  const strips = Array.from({ length: count }, (_, i) => {
    const strip = (i === 0 ? picture : picture.cloneNode(true)) as HTMLElement;
    strip.classList.add('genie-strip');
    const above = Math.max(0, i * band - (down && i > 0 ? SEAM_PX : 0));
    const below = Math.max(0, rect.height - (i + 1) * band - (!down && i < count - 1 ? SEAM_PX : 0));
    Object.assign(strip.style, {
      position: 'fixed',
      left: `${rect.left}px`,
      top: `${rect.top}px`,
      width: `${rect.width}px`,
      height: `${rect.height}px`,
      maxWidth: 'none',
      maxHeight: 'none',
      margin: '0',
      transformOrigin: '0 0',
      willChange: 'transform',
      // the strip's own band, once: the warp carries it, so the cut never moves
      clipPath: `inset(${above}px 0 ${below}px 0)`,
    });
    layer.append(strip);
    return strip;
  });
  document.body.append(layer);
  for (const strip of strips) {
    const boxes = strip.querySelectorAll('*');
    for (const { index, top, left } of scrolled) {
      const box = boxes[index];
      if (box) box.scrollTo(left, top);
    }
  }

  /** Every strip on its piece of the funnel at `t` of the way into the button. */
  const draw = (t: number): void => {
    const quads = genieQuads(rect, target, count, t);
    strips.forEach((strip, i) => {
      const quad = quads[i];
      if (quad) strip.style.transform = matrixOf(warpOf(rect.width, i * band, (i + 1) * band, quad, origin));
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
  const start = performance.now();
  const tick = (now: number): void => {
    const elapsed = now - start;
    draw(progress(elapsed));
    if (elapsed < duration) frame = requestAnimationFrame(tick);
    else finish();
  };
  frame = requestAnimationFrame(tick);
  return { finished, cancel: finish };
}
