import { COVER_UPLOAD_MAX_BYTES } from '@/lib/publishing/options/limits';

/**
 * ── A cover, made in the browser (ADR-117) ───────────────────────────────────
 *
 * A frame of the clip's small copy, or a picture the person picked, drawn on a white ground (a JPEG keeps no
 * transparency) and sent as the best JPEG that fits `COVER_UPLOAD_MAX_BYTES`. Nothing leaves the page here: the
 * server reads every cover again by its first bytes and its size (`publish-actions.ts`).
 */

/** A cover's longest side: the size of the clip itself, 1080 by 1920. */
const MAX_SIDE = 1920;
/** From the best quality down, until one fits: a busy photograph at 1080 by 1920 needs the lower steps. */
const QUALITIES = [0.92, 0.85, 0.75, 0.65, 0.55] as const;
const PICKABLE = new Set(['image/jpeg', 'image/png']);

function jpegOf(canvas: HTMLCanvasElement, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
}

/** A picture drawn at most `MAX_SIDE` on its longer side, on white. */
function drawn(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement | null {
  const scale = Math.min(1, MAX_SIDE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d');
  if (!context) return null;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** The best JPEG of a drawn picture that fits, or null when none does. */
async function fitted(canvas: HTMLCanvasElement | null): Promise<Blob | null> {
  if (!canvas) return null;
  for (const quality of QUALITIES) {
    const blob = await jpegOf(canvas, quality);
    if (blob && blob.size <= COVER_UPLOAD_MAX_BYTES) return blob;
  }
  return null;
}

/** A picture the person picked, made small enough to send; null when it is not a JPEG or PNG or cannot be read. */
export async function coverFromFile(file: File): Promise<Blob | null> {
  if (!PICKABLE.has(file.type)) return null;
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = drawn(bitmap, bitmap.width, bitmap.height);
    bitmap.close();
    return await fitted(canvas);
  } catch {
    // a file that claims to be a picture and is not one: the window says it could not be read
    return null;
  }
}

/** The frame a video shows now, made small enough to send; null before it shows one. */
export function coverFromVideo(video: HTMLVideoElement): Promise<Blob | null> {
  if (video.videoWidth === 0 || video.videoHeight === 0) return Promise.resolve(null);
  return fitted(drawn(video, video.videoWidth, video.videoHeight));
}

/** The first of a video's events, once; an `error` among them so a file that never loads cannot hold the window. */
function first(video: HTMLVideoElement, events: readonly string[]): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      for (const name of events) video.removeEventListener(name, done);
      resolve();
    };
    for (const name of events) video.addEventListener(name, done);
  });
}

/** A video moved to a moment, resolved once it shows that moment, at once when it already does or cannot. */
export async function seekTo(video: HTMLVideoElement, seconds: number): Promise<void> {
  if (video.readyState < 2) await first(video, ['loadeddata', 'error']);
  if (video.error) return;
  if (Math.abs(video.currentTime - seconds) < 0.01) return;
  const shown = first(video, ['seeked', 'error']);
  video.currentTime = seconds;
  await shown;
}
