import 'server-only'

import { getEncryptionKey } from '@/lib/env'
import { within } from '@/lib/net/within'
import { keptNoteKey, writeNote } from '@/lib/origin/note'
import { EDGE_DOOR_PATH } from '@/lib/site-paths'
import { appUrl } from '@/lib/urls'

import type { EdgeAsk } from './contract'
import { digestOf, EDGE_BOUND, EDGE_NOTE_HEADER, EDGE_STATUS_HEADER } from './names'

/**
 * Our own server's half of the edge door: an ask signed, sent to the site's own address, which the
 * Worker answers itself, and its answer given back with the status the operation gave. Whatever else
 * comes back (a page of protection, an error on the way, a refusal) is thrown, and so is a silence
 * longer than `withinMs`. Nothing is sent twice: the caller knows what to do without an answer.
 */
export async function askWorker(ask: EdgeAsk, withinMs: number): Promise<Response> {
  const body = new TextEncoder().encode(JSON.stringify(ask))
  const headers = { 'content-type': 'application/json', [EDGE_NOTE_HEADER]: await noteFor(body) }
  return within(withinMs, async (signal) => {
    const init = {
      method: 'POST',
      headers,
      body,
      signal,
      redirect: 'manual',
      cache: 'no-store',
    } as const
    const answer = await fetch(`${appUrl()}${EDGE_DOOR_PATH}`, init)
    const status = answer.headers.get(EDGE_STATUS_HEADER)
    if (status === null) throw new Error(await refusalOf(ask, answer))
    return new Response(await answer.arrayBuffer(), {
      status: Number(status),
      headers: answer.headers,
    })
  })
}

async function noteFor(body: Uint8Array): Promise<string> {
  const key = await keptNoteKey(new Uint8Array(getEncryptionKey()), 'edge')
  return writeNote(key, { claims: await digestOf(body), bound: EDGE_BOUND, now: Date.now() })
}

/** `cf-mitigated` is how Cloudflare marks a challenge of its own, which a server cannot solve. */
async function refusalOf({ operation }: EdgeAsk, answer: Response): Promise<string> {
  const mitigated = answer.headers.get('cf-mitigated')
  const words = mitigated
    ? `stopped on the way (${mitigated})`
    : (await answer.text()).slice(0, 200)
  return `the Worker’s door did not carry out “${operation}”: ${answer.status} ${words}`
}
