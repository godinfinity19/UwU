/**
 * One connection to Redis. Replies come back in the order commands left, so a connection whose order is in doubt
 * (a late, garbled or unasked reply) is destroyed with everything that waits on it.
 */
import { connect } from 'node:net'

import { RespError, replyReader, type Reply } from './resp'

export type LinkOptions = {
  readonly host: string
  readonly port: number
  readonly connectMs: number
  readonly answerMs: number
  readonly maxValueBytes: number
  readonly maxWaiting: number
}

export type Link = {
  /** The reply, or null when the connection failed, was too slow or is too full. */
  ask(command: readonly string[]): Promise<Reply | null>
  readonly isDead: () => boolean
  close(): void
}

type Waiting = { done(reply: Reply | null): void; readonly timer: NodeJS.Timeout }

const encode = (command: readonly string[]): string =>
  `*${command.length}\r\n${command.map((part) => `$${Buffer.byteLength(part)}\r\n${part}\r\n`).join('')}`

export function openLink(options: LinkOptions, onBroken: (why: string) => void): Promise<Link | null> {
  return new Promise((opened) => {
    const socket = connect({ host: options.host, port: options.port })
    const reader = replyReader({ maxBulkBytes: options.maxValueBytes })
    const waiting: Waiting[] = []
    let dead = false

    function end(why: string | null): void {
      if (dead) return
      dead = true
      clearTimeout(connecting)
      socket.destroy()
      for (const one of waiting.splice(0)) {
        clearTimeout(one.timer)
        one.done(null)
      }
      if (why !== null) onBroken(why)
      opened(null)
    }

    const connecting = setTimeout(() => end('no connection in time'), options.connectMs)
    const link: Link = {
      isDead: () => dead,
      close: () => end(null),
      ask(command) {
        if (dead || waiting.length >= options.maxWaiting) return Promise.resolve(null)
        return new Promise((done) => {
          waiting.push({ done, timer: setTimeout(() => end('no answer in time'), options.answerMs) })
          socket.write(encode(command))
        })
      },
    }

    socket.setNoDelay(true)
    socket.unref()
    socket.on('connect', () => {
      clearTimeout(connecting)
      opened(link)
    })
    socket.on('error', (error) => end(`connection failed (${(error as NodeJS.ErrnoException).code ?? 'no code'})`))
    socket.on('close', () => end('connection closed'))
    socket.on('data', (chunk) => {
      try {
        for (const reply of reader.push(chunk)) {
          const one = waiting.shift()
          if (!one) return end('a reply nobody asked for')
          clearTimeout(one.timer)
          one.done(reply)
        }
      } catch (error) {
        end(error instanceof RespError ? error.message : 'a reply that could not be read')
      }
    })
  })
}
