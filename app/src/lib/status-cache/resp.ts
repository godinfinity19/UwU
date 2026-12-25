/**
 * Redis's replies, for the three a cache asks for (RESP2): simple, error and bulk. Everything else, and any length
 * past what was agreed, is refused: after a refusal the stream is out of step, so the reader stays broken and its
 * connection has to go.
 */

export type Reply =
  | { readonly type: 'simple' | 'error'; readonly text: string }
  | { readonly type: 'bulk'; readonly value: Buffer | null }

export class RespError extends Error {}

const LINE_MAX = 512
const END = '\r\n'

type Read = { readonly reply: Reply; readonly used: number }

export function replyReader({ maxBulkBytes }: { maxBulkBytes: number }): { push(chunk: Buffer): Reply[] } {
  let pieces: Buffer[] = []
  let held = 0
  /* the bytes the reply at the front needs before it is worth reading again, so a large one is joined once */
  let needed = 0
  let broken = false

  function bulk(all: Buffer, header: string, start: number): Read | number {
    if (header === '-1') return { reply: { type: 'bulk', value: null }, used: start }
    if (!/^\d{1,9}$/.test(header)) throw new RespError('a bulk reply has no usable length')
    const length = Number(header)
    if (length > maxBulkBytes) throw new RespError('a bulk reply is longer than the limit')
    const used = start + length + END.length
    if (all.length < used) return used
    if (all.toString('latin1', start + length, used) !== END) throw new RespError('a bulk reply is not as long as it said')
    return { reply: { type: 'bulk', value: all.subarray(start, start + length) }, used }
  }

  /** The reply at the front of `all`, or how many bytes it needs in all before it can be read. */
  function front(all: Buffer): Read | number {
    const end = all.subarray(0, LINE_MAX + END.length).indexOf(END)
    if (end < 0) {
      if (all.length > LINE_MAX) throw new RespError('a reply line does not end')
      return all.length + 1
    }
    const kind = String.fromCharCode(all[0] ?? 0)
    const text = all.toString('utf8', 1, end)
    const start = end + END.length
    if (kind === '$') return bulk(all, text, start)
    if (kind === '+') return { reply: { type: 'simple', text }, used: start }
    if (kind === '-') return { reply: { type: 'error', text }, used: start }
    throw new RespError('a reply of a kind that was not asked for')
  }

  function drain(): Reply[] {
    let rest = pieces.length === 1 ? (pieces[0] as Buffer) : Buffer.concat(pieces)
    const replies: Reply[] = []
    needed = 0
    while (rest.length > 0) {
      const next = front(rest)
      if (typeof next === 'number') {
        needed = next
        break
      }
      replies.push(next.reply)
      rest = rest.subarray(next.used)
    }
    pieces = rest.length > 0 ? [rest] : []
    held = rest.length
    return replies
  }

  return {
    push(chunk) {
      if (broken) throw new RespError('the stream is out of step')
      pieces.push(chunk)
      held += chunk.length
      if (held < needed) return []
      try {
        return drain()
      } catch (error) {
        broken = true
        pieces = []
        throw error
      }
    },
  }
}
