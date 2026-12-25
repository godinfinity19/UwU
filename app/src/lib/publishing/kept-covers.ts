import 'server-only';

import { databasePhase } from '@/lib/env';
import { createSupabaseAdminClient } from '@/lib/supabase/admin';
import { IDEMPOTENT } from '@/lib/supabase/fetch';

import { coverAddress } from './clip-address';
import { imageTypeOf } from './images';

/**
 * ── A publication's cover, kept until its platform has taken it (ADR-151, migration 0031) ──
 *
 * Instagram fetches a Reel's cover from an address while it processes the Reel, and YouTube takes a Short's thumbnail
 * only once it has processed the video: both after the request that chose the cover. The picture waits in the private
 * `covers` bucket under its organisation and its publication, and is let go once the publication ends. Nothing here
 * throws, and a cover that cannot be kept never stops a clip: the platform then shows the cover it chooses itself,
 * and the server's log says why.
 *
 * Only the service role reaches the bucket (it has no policy). Every path is built here from two ids the database
 * gave, so no caller's words ever reach a storage key.
 */

const BUCKET = 'covers';
/** How long Instagram's address for a cover lasts: Meta fetches it while it processes the Reel, within minutes. */
const SIGNED_FOR_SECONDS = 6 * 60 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Where a publication's cover waits; null for ids the database could not have given. */
function pathOf(orgId: string, publicationId: string): string | null {
  return UUID.test(orgId) && UUID.test(publicationId) ? `${orgId}/${publicationId}.jpg` : null;
}

/** The bucket, as the service role reaches it. */
const bucket = () => createSupabaseAdminClient().storage.from(BUCKET);

/** Why a storage call did not answer, for the log: its own message, or that it threw. */
const why = (error: unknown): string => (error instanceof Error ? error.message : typeof error === 'object' && error && 'message' in error ? String(error.message) : 'no reason given');

/**
 * A cover kept for a publication: true once it is in the bucket. The upload replaces whatever waits at its path with
 * the same bytes, so it may be sent again when the network loses it (ADR-193).
 */
export async function keepCover(orgId: string, publicationId: string, bytes: Uint8Array): Promise<boolean> {
  const path = pathOf(orgId, publicationId);
  const type = imageTypeOf(bytes);
  if (!path || !type) return false;
  try {
    const { error } = await bucket().upload(path, bytes, { contentType: type, upsert: true, headers: { [IDEMPOTENT.header]: IDEMPOTENT.value } });
    if (!error) return true;
    console.warn(`[publishing] the cover of publication ${publicationId} was not kept: ${why(error)}`);
  } catch (error) {
    console.warn(`[publishing] the cover of publication ${publicationId} was not kept: ${why(error)}`);
  }
  return false;
}

/**
 * A short address a platform fetches a kept cover from; null when none is kept, or the address could not be made.
 * Supabase's storage signs one itself; our own answers nobody without the gateway's key, so there the address is on
 * our site (`cover-fetch.ts`), for a JPEG alone.
 */
export async function keptCoverAddress(orgId: string, publicationId: string): Promise<string | null> {
  const path = pathOf(orgId, publicationId);
  if (!path) return null;
  if (databasePhase() !== 'supabase') {
    const kept = await readKeptCover(orgId, publicationId);
    return kept && imageTypeOf(kept) === 'image/jpeg' ? coverAddress({ orgId, publicationId }) : null;
  }
  try {
    const { data, error } = await bucket().createSignedUrl(path, SIGNED_FOR_SECONDS);
    // a publication that kept no cover has no object to sign: that is the ordinary case, not a failure
    return error || !data?.signedUrl ? null : data.signedUrl;
  } catch (error) {
    console.warn(`[publishing] no address could be made for the cover of publication ${publicationId}: ${why(error)}`);
    return null;
  }
}

/** A kept cover's bytes, for a platform that is handed the picture itself; null when none is kept. */
export async function readKeptCover(orgId: string, publicationId: string): Promise<Uint8Array | null> {
  const path = pathOf(orgId, publicationId);
  if (!path) return null;
  try {
    const { data, error } = await bucket().download(path);
    if (error || !data) return null;
    const bytes = new Uint8Array(await data.arrayBuffer());
    return imageTypeOf(bytes) ? bytes : null;
  } catch (error) {
    console.warn(`[publishing] the cover of publication ${publicationId} could not be read: ${why(error)}`);
    return null;
  }
}

/** A kept cover as the bucket lists it: the publication it waits for, and when it was kept (null when the bucket did not say). */
export type KeptCoverEntry = { readonly publicationId: string; readonly keptAt: number | null };

/** Storage's default page of a listing (its guide "List all files in a bucket"): a shorter page is the folder's last. */
const LIST_PAGE = 100;
/** A cover's file, as `pathOf` names it. */
const COVER_FILE = /^(.+)\.jpg$/;

type Listed = { readonly name: string; readonly id: string | null; readonly created_at?: string | null };

/** One folder of the bucket, a page at a time, up to `max` entries; null when it could not be listed. */
async function listFolder(folder: string, max: number): Promise<Listed[] | null> {
  const found: Listed[] = [];
  try {
    for (let offset = 0; offset < max; offset += LIST_PAGE) {
      const { data, error } = await bucket().list(folder, { limit: LIST_PAGE, offset, sortBy: { column: 'name', order: 'asc' } });
      if (error) {
        console.warn(`[publishing] the covers bucket could not be listed: ${why(error)}`);
        return null;
      }
      const page = (data ?? []) as Listed[];
      found.push(...page);
      if (page.length < LIST_PAGE) return found;
    }
    console.warn(`[publishing] the covers bucket holds more than ${max} entries in one folder: the rest wait for another day`);
    return found;
  } catch (error) {
    console.warn(`[publishing] the covers bucket could not be listed: ${why(error)}`);
    return null;
  }
}

/** The organisations with a folder in the bucket, by id; null when the bucket could not be listed. */
export async function coverOrganisations(max: number): Promise<readonly string[] | null> {
  const listed = await listFolder('', max);
  return listed && listed.filter((entry) => entry.id === null && UUID.test(entry.name)).map((entry) => entry.name);
}

/**
 * An organisation's kept covers, as many as `max`: only files named as `pathOf` names a cover, so a file that is not
 * one is never judged; null when its folder could not be listed.
 */
export async function keptCoversOf(orgId: string, max: number): Promise<readonly KeptCoverEntry[] | null> {
  if (!UUID.test(orgId)) return null;
  const listed = await listFolder(orgId, max);
  if (!listed) return null;
  return listed.flatMap((entry) => {
    const publicationId = COVER_FILE.exec(entry.name)?.[1];
    if (entry.id === null || !publicationId || !UUID.test(publicationId)) return [];
    const keptAt = entry.created_at ? Date.parse(entry.created_at) : Number.NaN;
    return [{ publicationId, keptAt: Number.isNaN(keptAt) ? null : keptAt }];
  });
}

/** The most objects Supabase Storage removes in one call (its guide "Delete Objects", read 2026-12-09). */
export const LET_GO_AT_ONCE = 1000;

/** What a log line says stayed behind: one cover by where it waits, or how many. */
const leftBehind = (paths: readonly string[]): string => (paths.length === 1 ? `the cover ${paths[0]} was not let go` : `${paths.length} covers were not let go`);

/** One call's worth of covers removed. Left behind, a cover is a picture nobody reads: the log says so, and nothing else waits on it. */
async function letGo(paths: string[]): Promise<void> {
  try {
    const { error } = await bucket().remove(paths);
    if (error) console.warn(`[publishing] ${leftBehind(paths)}: ${why(error)}`);
  } catch (error) {
    console.warn(`[publishing] ${leftBehind(paths)}: ${why(error)}`);
  }
}

/**
 * The covers of these publications let go: once each has ended, or as they leave with their account. A publication
 * that kept none asks nothing of anyone, no publication at all asks nothing of the storage, and more of them than
 * the storage removes at once go in as many calls as that takes.
 */
export async function dropKeptCovers(orgId: string, publicationIds: readonly string[]): Promise<void> {
  const paths = publicationIds.map((publicationId) => pathOf(orgId, publicationId)).filter((path): path is string => path !== null);
  for (let from = 0; from < paths.length; from += LET_GO_AT_ONCE) await letGo(paths.slice(from, from + LET_GO_AT_ONCE));
}

/** A publication's cover let go, once the publication has ended. */
export const dropKeptCover = (orgId: string, publicationId: string): Promise<void> => dropKeptCovers(orgId, [publicationId]);

/**
 * The covers of publications that left with what was deleted, an account or an engine connection, let go: the
 * database's cascade takes the rows, and a cover is not a row that could follow them. `holders` were read before the
 * delete, and this is called only once it has worked. Null when they could not be read: the delete is never refused
 * for a picture, and the log says whose cover may be left.
 */
export async function letLeavingCoversGo(orgId: string, holders: readonly string[] | null, whose: string): Promise<void> {
  if (holders) return dropKeptCovers(orgId, holders);
  console.warn(`[publishing] a cover kept for ${whose} may be left in storage: its publications could not be read before it was removed`);
}
