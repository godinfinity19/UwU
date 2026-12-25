/**
 * Where a name leads, asked of the name server itself. Never through Node's own `dns.lookup`, which waits on a thread
 * and has two of them: a name whose server stays silent holds one for ten seconds, also after its request was given up,
 * so two such names kept this process from opening any connection, the database's included. Here a question holds a
 * socket and nothing else, and is over by itself.
 */
import type { LookupAddress } from 'node:dns'
import { Resolver } from 'node:dns/promises'

/** The addresses of a name, all of one family; fails with the reason when it has none. */
export type AddressesOf = (host: string) => Promise<LookupAddress[]>

export interface NamesOptions {
  /** Without it the machine's own: Docker's, which also knows the containers beside this one by their names. */
  readonly servers?: readonly string[]
  /** A name server silent for so long is asked once more, and then has twice as long. */
  readonly tryMs?: number
}

const failedWith = (error: unknown, code: string): boolean =>
  (error as NodeJS.ErrnoException).code === code

/** Every machine's own name for itself, which nobody is asked for (RFC 6761). */
const isThisMachine = (host: string): boolean => host === 'localhost' || host.endsWith('.localhost')

export function namesAt({ servers, tryMs = 2_000 }: NamesOptions = {}): AddressesOf {
  return async (host) => {
    if (isThisMachine(host)) return [{ address: '127.0.0.1', family: 4 }]
    // One resolver for each name. It learns how quick its server is and shortens its patience to that: after ten quick
    // names it gives up one that takes a second and a half, as the name of a customer's far server may.
    const resolver = new Resolver({ timeout: tryMs, tries: 2 })
    if (servers) resolver.setServers(servers)
    const ask = (family: 4 | 6): Promise<string[]> =>
      family === 4 ? resolver.resolve4(host) : resolver.resolve6(host)
    const found = async (family: 4 | 6): Promise<LookupAddress[]> => {
      // a server that could not say is asked once more, as by the system's own lookup; Node's resolver takes it as said
      const addresses = await ask(family).catch((error: unknown) => {
        if (failedWith(error, 'ESERVFAIL')) return ask(family)
        throw error
      })
      return addresses.map((address) => ({ address, family }))
    }
    // IPv6 only for a name that has nothing else. The container has no way out by it, and Node gives every address but
    // the last a quarter of a second: with one it cannot reach at the end, a far host would never be connected to.
    return found(4).catch((error: unknown) => {
      if (failedWith(error, 'ENODATA')) return found(6)
      throw error
    })
  }
}
