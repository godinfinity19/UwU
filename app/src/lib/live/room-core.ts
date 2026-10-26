import type { LiveEvent } from './protocol'

/** A socket as a room sees it: something it can send to and close. */
export type RoomSocket = {
  send(data: string): void
  close(code?: number, reason?: string): void
}

/**
 * Send one event to every open page of an organisation; returns how many it
 * reached. A socket closing under us is skipped: its close handler runs next.
 */
export function broadcast(sockets: readonly RoomSocket[], event: LiveEvent): number {
  const data = JSON.stringify(event)
  let reached = 0
  for (const socket of sockets) {
    try {
      socket.send(data)
      reached += 1
    } catch {
      // closing under us; `webSocketClose` cleans it up
    }
  }
  return reached
}

/* RFC 6455 §7.4: 1004 is reserved, and 1005, 1006 and 1015 are only ever reported, never sent */
const isSendableCode = (code: number): boolean =>
  code === 1000 || (code >= 1001 && code <= 1003) || (code >= 1007 && code <= 1014) || (code >= 3000 && code <= 4999)

/**
 * Answer a page's close. The runtime may already have closed the socket, and
 * a code the page could only have been reported (a dropped connection) cannot
 * be sent back, so it becomes a normal close.
 */
export function closeQuietly(socket: RoomSocket, code: number, reason: string): void {
  try {
    socket.close(isSendableCode(code) ? code : 1000, reason)
  } catch {
    // already closed by the runtime
  }
}
