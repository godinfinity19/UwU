import 'server-only';

import { createSupabaseAdminClient } from '@/lib/supabase/admin';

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

/** A cover kept for a publication: true once it is in the bucket. */
export async function keepCover(orgId: string, publicationId: string, bytes: Uint8Array): Promise<boolean> {
  const path = pathOf(orgId, publicationId);
  const type = imageTypeOf(bytes);
  if (!path || !type) return false;
  try {
    const { error } = await bucket().upload(path, bytes, { contentType: type, upsert: true });
    if (!error) return true;
    console.error(`[publishing] the cover of publication ${publicationId} was not kept: ${why(error)}`);
  } catch (error) {
    console.error(`[publishing] the cover of publication ${publicationId} was not kept: ${why(error)}`);
  }
  return false;
}

/** A short address a platform fetches a kept cover from; null when none is kept, or the address could not be made. */
export async function keptCoverAddress(orgId: string, publicationId: string): Promise<string | null> {
  const path = pathOf(orgId, publicationId);
  if (!path) return null;
  try {
    const { data, error } = await bucket().createSignedUrl(path, SIGNED_FOR_SECONDS);
    // a publication that kept no cover has no object to sign: that is the ordinary case, not a failure
    return error || !data?.signedUrl ? null : data.signedUrl;
  } catch (error) {
    console.error(`[publishing] no address could be made for the cover of publication ${publicationId}: ${why(error)}`);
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
    console.error(`[publishing] the cover of publication ${publicationId} could not be read: ${why(error)}`);
    return null;
  }
}

/** The most objects Supabase Storage removes in one call (its guide "Delete Objects", read 2026-12-09). */
const LET_GO_AT_ONCE = 1000;

/** What a log line says stayed behind: one cover by where it waits, or how many. */
const leftBehind = (paths: readonly string[]): string => (paths.length === 1 ? `the cover ${paths[0]} was not let go` : `${paths.length} covers were not let go`);

/** One call's worth of covers removed. Left behind, a cover is a picture nobody reads: the log says so, and nothing else waits on it. */
async function letGo(paths: string[]): Promise<void> {
  try {
    const { error } = await bucket().remove(paths);
    if (error) console.error(`[publishing] ${leftBehind(paths)}: ${why(error)}`);
  } catch (error) {
    console.error(`[publishing] ${leftBehind(paths)}: ${why(error)}`);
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
  console.error(`[publishing] a cover kept for ${whose} may be left in storage: its publications could not be read before it was removed`);
}
