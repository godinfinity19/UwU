import 'server-only';

/**
 * ── What every shape of the model's gateway shares (ADR-166, ADR-167) ──────
 *
 * An answer in one shape, a refusal in one word, and the parts more than one ask carries: the clip's sound, which the
 * model hears, and the craft the workflow's own node writes with. Each part is read within its bound or refused, and
 * nothing read here is kept.
 */

/** Four minutes of a clip's sound are about a megabyte (`render.HEARD_BITS`); Google takes 20 MB a request inline. */
export const SOUND_MAX_BYTES = 4 * 1024 * 1024;
export const CRAFT_MAX = 8000;

/**
 * What the gateway answers: JSON for every ask but a painted scene, which is the picture itself, so the workflow
 * takes it as a file and hands it on as it came, with no base64 to undo in a node that runs code.
 */
export type GatewayAnswer =
  | { readonly status: number; readonly body: Readonly<Record<string, unknown>> }
  | { readonly status: 200; readonly picture: { readonly bytes: Uint8Array; readonly type: string } };

export const refused = (status: number, word: string): GatewayAnswer => ({ status, body: { refused: word } });

/** An Ogg file by its first bytes: every Ogg page opens with `OggS`. */
function isOgg(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 28 && String.fromCharCode(...bytes.subarray(0, 4)) === 'OggS';
}

/** The clip's sound a request carried: an Ogg file within its bound, or null. */
export async function soundOf(form: FormData): Promise<Uint8Array | null> {
  const sound = form.get('sound');
  if (!(sound instanceof Blob) || sound.size > SOUND_MAX_BYTES) return null;
  const bytes = new Uint8Array(await sound.arrayBuffer());
  return isOgg(bytes) ? bytes : null;
}

/** The craft a request carried within its bound, none at all being an empty craft; null for one past it. */
export function craftOf(form: FormData): string | null {
  const craft = form.get('craft') ?? '';
  return typeof craft === 'string' && craft.length <= CRAFT_MAX ? craft : null;
}
