/**
 * What Linux still holds for whoever is connected to a port of ours: handed over by this process, not yet
 * received on the other side. Node says nothing of it and calls an answer given once the system has its
 * last bytes, which can be megabytes before a slow reader has them.
 */
import { readFileSync } from 'node:fs'

/** The system's own list of this network's connections, one on a line, its numbers in hexadecimal. */
const CONNECTIONS = '/proc/net/tcp'

const inHex = (value: string): number => Number.parseInt(value, 16)

function listed(): string[] {
  try {
    return readFileSync(CONNECTIONS, 'latin1').split('\n').slice(1)
  } catch {
    return [] // another system than Linux, where only the tests run
  }
}

/** How many bytes are underway from `port`, those of connections this process has let go of included. */
export function bytesUnderway(port: number): number {
  const sent = listed().map((line) => {
    const [, from = '', , , queues = ''] = line.trim().split(/\s+/)
    return inHex(from.split(':')[1] ?? '') === port ? inHex(queues.split(':')[0] ?? '') : 0
  })
  return sent.reduce((sum, bytes) => sum + bytes, 0)
}
