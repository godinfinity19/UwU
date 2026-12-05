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

/** A publication's cover let go, once the publication has ended; a publication that kept none asks nothing of anyone. */
export async function dropKeptCover(orgId: string, publicationId: string): Promise<void> {
  const path = pathOf(orgId, publicationId);
  if (!path) return;
  try {
    const { error } = await bucket().remove([path]);
    // left behind, a cover is a picture nobody reads: the log says so, and nothing else waits on it
    if (error) console.error(`[publishing] the cover of publication ${publicationId} was not let go: ${why(error)}`);
  } catch (error) {
    console.error(`[publishing] the cover of publication ${publicationId} was not let go: ${why(error)}`);
  }
}
