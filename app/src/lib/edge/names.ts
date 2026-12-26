/**
 * What the two halves of the edge door agree on: our own server asking the Worker for what only
 * Cloudflare holds. The note (`lib/origin/note.ts`) carries the digest of the body it was written for,
 * so the door knows who asks before it reads a byte of what is asked.
 */
import { toBase64Url } from '@/lib/crypto/base64url'
import { EDGE_DOOR_PATH } from '@/lib/site-paths'

export const EDGE_NOTE_HEADER = 'x-uwu-edge'
/** On an answer an operation gave, the status it gave. An answer without it is no operation's. */
export const EDGE_STATUS_HEADER = 'x-uwu-edge-status'
/** What a note of this door is bound to beside its body: the one way of asking. */
export const EDGE_BOUND = ['POST', EDGE_DOOR_PATH] as const

export async function digestOf(bytes: Uint8Array): Promise<string> {
  return toBase64Url(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)))
}
