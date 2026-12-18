import 'server-only';

import { getEncryptionKey } from '@/lib/env';
import { CLIP_FETCH_PATH } from '@/lib/site-paths';
import { oneLine } from '@/lib/text';
import { dashboardUrl } from '@/lib/urls';

import { mintClipTicket } from './clip-ticket';

/**
 * The address Meta fetches a clip from itself (ADR-172), for a clip no request of ours may carry (BUG-61): on the
 * dashboard's host, under the clip's own name, its ticket in the query, where the Worker's logs redact it
 * (`redact_query_string`) and the error tracker cuts it (`stripQueries`). `clip-fetch.ts` answers it. Null when this
 * deployment names no dashboard address or cannot sign; the server's log says which.
 */
export async function clipAddress(
  subject: { readonly orgId: string; readonly publicationId: string; readonly n: number; readonly bytes: number },
  now: number = Date.now(),
): Promise<string | null> {
  const origin = dashboardUrl().replace(/\/+$/, '');
  if (!origin) {
    console.error('[publishing] no clip address was made: this deployment names no dashboard address');
    return null;
  }
  try {
    const ticket = await mintClipTicket(new Uint8Array(getEncryptionKey()), subject, now);
    return `${origin}${CLIP_FETCH_PATH}/clip-${subject.n}.mp4?t=${ticket}`;
  } catch (error) {
    console.error(`[publishing] no clip address was made: ${error instanceof Error ? oneLine(error.message) : 'the ticket was not signed'}`);
    return null;
  }
}
