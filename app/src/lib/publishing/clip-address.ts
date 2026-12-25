import 'server-only';

import { getEncryptionKey } from '@/lib/env';
import { CLIP_FETCH_PATH } from '@/lib/site-paths';
import { oneLine } from '@/lib/text';
import { dashboardUrl } from '@/lib/urls';

import { mintClipTicket } from './clip-ticket';
import { COVER_FILE_NAME, mintCoverTicket } from './cover-ticket';

/**
 * The addresses Meta fetches from itself (ADR-172): a clip no request of ours may carry (BUG-61), and, once the
 * database is our own, a Reel's kept cover, since our storage answers nobody without the gateway's key. Each is on the
 * dashboard's host under one path, its ticket in the query, where the Worker's logs redact it (`redact_query_string`)
 * and the error tracker cuts it (`stripQueries`). Null when this deployment names no dashboard address or cannot sign;
 * the server's log says which.
 */
async function addressOf(what: 'clip' | 'cover', file: string, mint: (key: Uint8Array) => Promise<string>): Promise<string | null> {
  const origin = dashboardUrl().replace(/\/+$/, '');
  if (!origin) {
    console.warn(`[publishing] no ${what} address was made: this deployment names no dashboard address`);
    return null;
  }
  try {
    return `${origin}${CLIP_FETCH_PATH}/${file}?t=${await mint(new Uint8Array(getEncryptionKey()))}`;
  } catch (error) {
    console.warn(`[publishing] no ${what} address was made: ${error instanceof Error ? oneLine(error.message) : 'the ticket was not signed'}`);
    return null;
  }
}

/** Where `clip-fetch.ts` answers a publication's clip from. */
export function clipAddress(
  subject: { readonly orgId: string; readonly publicationId: string; readonly n: number; readonly bytes: number },
  now: number = Date.now(),
): Promise<string | null> {
  return addressOf('clip', `clip-${subject.n}.mp4`, (key) => mintClipTicket(key, subject, now));
}

/** Where `cover-fetch.ts` answers a publication's kept cover from. */
export function coverAddress(subject: { readonly orgId: string; readonly publicationId: string }, now: number = Date.now()): Promise<string | null> {
  return addressOf('cover', COVER_FILE_NAME, (key) => mintCoverTicket(key, subject, now));
}
