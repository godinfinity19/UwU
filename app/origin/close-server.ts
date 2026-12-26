/**
 * How an HTTP server ends without cutting whoever it is answering. Node's own `close()` takes no new
 * connection but keeps the ones it has, and goes on answering them, so each is closed as it falls quiet.
 * Made with the server, since only what saw every connection knows the spares: ones a proxy opened and
 * never asked anything on, which Node counts as busy.
 *
 * It is over once every reader's side has received the whole of its answer. What the system still held for
 * one would go with the container's network when the process ends, and the reader would wait for it for
 * ever, told neither of an end nor of a break.
 */
import type { Server } from 'node:http'
import type { AddressInfo, Socket } from 'node:net'
import { setTimeout as delay } from 'node:timers/promises'

import { bytesUnderway } from './underway'

const LOOK_EVERY_MS = 50

/** Ends the server. Says whether everybody was answered; whoever was not, `withinMs` later, is cut. */
export type Closer = (withinMs: number) => Promise<boolean>

/** Lets each connection go once its answer is given. Says whether all were, or the time was up. */
function letGo(server: Server, spares: ReadonlySet<Socket>, withinMs: number): Promise<boolean> {
  return new Promise((resolve) => {
    let wasCut = false
    const sweeping = setInterval(() => {
      server.closeIdleConnections()
      for (const spare of spares) spare.destroy()
    }, LOOK_EVERY_MS)
    const timeIsUp = setTimeout(() => {
      wasCut = true
      server.closeAllConnections()
    }, withinMs)
    server.close(() => {
      clearInterval(sweeping)
      clearTimeout(timeIsUp)
      resolve(!wasCut)
    })
  })
}

/** Waits until nothing is underway from the port any more. Says whether that was before the deadline. */
async function isReceived(port: number, deadline: number): Promise<boolean> {
  while (bytesUnderway(port) > 0) {
    if (Date.now() >= deadline) return false
    await delay(LOOK_EVERY_MS)
  }
  return true
}

export function closerOf(server: Server): Closer {
  const spares = new Set<Socket>()
  server.on('connection', (socket: Socket) => {
    spares.add(socket)
    socket.once('close', () => spares.delete(socket))
  })
  server.on('request', ({ socket }) => spares.delete(socket))

  return async (withinMs) => {
    const deadline = Date.now() + withinMs
    // asked before it closes, after which it has no address; nor has one that is closed twice
    const address = server.address() as AddressInfo | null
    const isGiven = await letGo(server, spares, withinMs)
    return isGiven && (!address || (await isReceived(address.port, deadline)))
  }
}
