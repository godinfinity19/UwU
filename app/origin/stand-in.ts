/** For the front's tests: an app of a few lines behind it, and the Worker's half of the signature in front. */
import http from 'node:http'
import type { AddressInfo } from 'node:net'

import { noteKey } from '../src/lib/origin/note'
import { writePassage, type Passage } from '../src/lib/origin/passage'

export const KEY = noteKey(
  Uint8Array.from({ length: 32 }, (_, i) => i),
  'forward',
)
export const PASSAGE: Passage = {
  host: 'dashboard.example.com',
  scheme: 'https',
  address: '203.0.113.9',
  country: 'EG',
  unwraps: true,
}

const started: http.Server[] = []

/** Listens on a free port of this machine until `stopAll`. */
export async function listen(server: http.Server): Promise<number> {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  started.push(server)
  return (server.address() as AddressInfo).port
}

export async function stopAll(): Promise<void> {
  await Promise.all(
    started.splice(0).map((server) => {
      server.closeAllConnections()
      return new Promise((resolve) => server.close(resolve))
    }),
  )
}

type Signed = {
  readonly method?: string
  readonly passage?: Partial<Passage>
  readonly now?: number
}

/** The passage a request for `target` carries when it comes from the Worker. */
export async function noteFor(
  target: string,
  { method = 'GET', passage = {}, now = Date.now() }: Signed = {},
): Promise<string> {
  return writePassage(await KEY, { ...PASSAGE, ...passage }, { method, target, now })
}

/** What a request's body held, whole. */
export async function readAll(stream: AsyncIterable<Uint8Array>): Promise<Buffer> {
  const pieces: Uint8Array[] = []
  for await (const piece of stream) pieces.push(piece)
  return Buffer.concat(pieces)
}
