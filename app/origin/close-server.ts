/**
 * How an HTTP server ends without cutting whoever it is answering. Node's own `close()` takes no new
 * connection but keeps the ones it has, and goes on answering them, so each is closed as it falls quiet.
 * Made with the server, since only what saw every connection knows the spares: ones a proxy opened and
 * never asked anything on, which Node counts as busy.
 */
import type { Server } from 'node:http'
import type { Socket } from 'node:net'

const SWEEP_EVERY_MS = 50

/** Ends the server. Says whether everybody was answered; whoever was not, `withinMs` later, is cut. */
export type Closer = (withinMs: number) => Promise<boolean>

export function closerOf(server: Server): Closer {
  const spares = new Set<Socket>()
  server.on('connection', (socket: Socket) => {
    spares.add(socket)
    socket.once('close', () => spares.delete(socket))
  })
  server.on('request', ({ socket }) => spares.delete(socket))

  return (withinMs) =>
    new Promise((resolve) => {
      let wasCut = false
      const sweeping = setInterval(() => {
        server.closeIdleConnections()
        for (const spare of spares) spare.destroy()
      }, SWEEP_EVERY_MS)
      const deadline = setTimeout(() => {
        wasCut = true
        server.closeAllConnections()
      }, withinMs)
      server.close(() => {
        clearInterval(sweeping)
        clearTimeout(deadline)
        resolve(!wasCut)
      })
    })
}
