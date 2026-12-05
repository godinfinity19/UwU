import 'server-only';

import { readCappedBytes } from '@/lib/net/capped-body';

import { isAccountPictureUrl } from './account-picture-url';

/**
 * ── An account's picture, read by the control plane ─────────────────────────
 *
 * The picture a YouTube channel is shown with, read from the address kept with the account (`account-picture-url.ts`)
 * and handed to the page by the account's picture route, so the visitor's browser never talks to the platform. One
 * request, four seconds, no redirect followed, no second try; what comes back is handed on only when its own first
 * bytes say it is a JPEG, a PNG or a WebP picture of a small size, so this origin never serves a page, a script or a
 * large file under a picture's name.
 */

const TIMEOUT_MS = 4_000;
/** A channel picture of 240 pixels is ten to thirty kilobytes; past this it is not one. */
export const MAX_ACCOUNT_PICTURE_BYTES = 200_000;

export type AccountPictureType = 'image/jpeg' | 'image/png' | 'image/webp';
export type AccountPicture = { readonly bytes: Uint8Array; readonly type: AccountPictureType };

const startsWith = (bytes: Uint8Array, start: readonly number[], at = 0): boolean => start.every((byte, i) => bytes[at + i] === byte);

/** What a picture is by its first bytes, or null when it is none of the three. Exported for its tests. */
export function pictureTypeOf(bytes: Uint8Array): AccountPictureType | null {
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  // "RIFF", four bytes of length, then "WEBP"
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  return null;
}

/** The bytes of an account's picture, or null whenever a small picture could not be read from a kept address. Never throws. */
export async function fetchAccountPicture(url: string, fetcher: typeof fetch = fetch): Promise<AccountPicture | null> {
  if (!isAccountPictureUrl(url)) return null;

  let res: Response;
  try {
    res = await fetcher(url, { headers: { accept: 'image/jpeg,image/png,image/webp' }, redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return null;
  }
  const declared = (res.headers.get('content-type') ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  if (!res.ok || !declared.startsWith('image/')) {
    await res.body?.cancel().catch(() => undefined);
    return null;
  }
  const bytes = await readCappedBytes(res, MAX_ACCOUNT_PICTURE_BYTES);
  if (!bytes) return null;
  const type = pictureTypeOf(bytes);
  return type ? { bytes, type } : null;
}
