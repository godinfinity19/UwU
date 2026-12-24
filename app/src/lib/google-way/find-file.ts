import 'server-only';

import { listArchive, type ArchiveEntry } from '@/lib/archive';
import type { HandedFile } from '@/lib/engine-model/pass';
import { fileTitleKeys, titleKey } from '@/lib/youtube/match';

import { isGoogleStorage, openFarArchive } from './far-source';

/**
 * ── Which file of a person's export is one video of theirs ───────────────────
 *
 * Only an archive's list is read, never a video. A file of the very size YouTube gives for the owner's own file is the
 * video. Google may hand over an MP4 it made instead, and then the one file named by the video's title is taken: a list
 * says no length, so the media service still holds that file to the length YouTube gives before anything is made of it
 * (`clips/verify.py`). Two that fit are never chosen between.
 */

export type WantedVideo = { readonly title: string; readonly sizeBytes: number | null };

/** Where the file lies: which of the addresses, and which of its bytes. */
export type FarFile = Omit<HandedFile, 'export'>;

/**
 * Why no file was taken: none fits, more than one does, an archive is not one that is read here, or (the one that may
 * pass on another try) the storage did not answer as asked.
 */
export type NoFile = 'not-in-export' | 'several' | 'damaged' | 'unreadable';

export type FoundFile = { readonly ok: true; readonly file: FarFile } | { readonly ok: false; readonly why: NoFile };

/** What an export keeps beside its videos, which may carry a video's own title. */
const NOT_A_VIDEO = /\.(?:csv|json|html?|txt|jpe?g|png|webp|srt|vtt|sbv)$/i;

const fileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

function isNamed(title: string, entry: ArchiveEntry): boolean {
  return !NOT_A_VIDEO.test(entry.name) && fileTitleKeys(fileName(entry.name)).includes(titleKey(title));
}

async function listAt(address: string): Promise<readonly ArchiveEntry[] | 'damaged' | 'unreadable'> {
  if (!isGoogleStorage(address)) return 'damaged';
  try {
    const listing = await listArchive(await openFarArchive(address));
    if (listing.ok) return listing.entries;
    // the word alone: its cause may hold the address
    console.error(`[google-way] an archive of an export was refused: ${listing.error.problem}`);
    return listing.error.problem === 'unreadable' ? 'unreadable' : 'damaged';
  } catch (error) {
    console.error(`[google-way] an archive of an export could not be opened: ${error instanceof Error ? error.message : 'unknown'}`);
    return 'unreadable';
  }
}

const farFile = (at: number, { dataOffset, packedSize, size, method, crc32 }: ArchiveEntry): FoundFile => ({
  ok: true,
  file: { at, offset: dataOffset, packed: packedSize, size, method, crc: crc32 },
});

/** The wanted video's file in an export's archives. */
export async function findFile(addresses: readonly string[], { title, sizeBytes }: WantedVideo): Promise<FoundFile> {
  const named: FoundFile[] = [];
  const unread = new Set<'damaged' | 'unreadable'>();
  for (const [at, address] of addresses.entries()) {
    const entries = await listAt(address);
    if (typeof entries === 'string') {
      unread.add(entries);
      continue;
    }
    const sized = entries.filter((entry) => entry.size === sizeBytes && !NOT_A_VIDEO.test(entry.name));
    const [only, second] = sized.length > 1 ? sized.filter((entry) => isNamed(title, entry)) : sized;
    // one of the very size, to the byte, is proof enough: the archives after it are not asked
    if (only && !second) return farFile(at, only);
    if (sized.length > 0) return { ok: false, why: 'several' };
    named.push(...entries.filter((entry) => isNamed(title, entry)).map((entry) => farFile(at, entry)));
  }
  // an archive that could not be read may hold the video, or a twin of the one a title names
  if (unread.size > 0) return { ok: false, why: unread.has('unreadable') ? 'unreadable' : 'damaged' };
  const [only, second] = named;
  if (second) return { ok: false, why: 'several' };
  return only ?? { ok: false, why: 'not-in-export' };
}
