/**
 * The next turn of the event loop, by which a read that has bytes waiting is answered in every runtime. A body read is
 * one, and as quick as the read itself; a timer is slowed to 4 ms in a browser, and to a second in a hidden tab.
 */
const nextTurn = (): Promise<unknown> => new Response('x').arrayBuffer()

/**
 * Deflated pieces unpacked, no faster than they are read.
 *
 * Not `pipeThrough`: a Worker's `DecompressionStream` takes all it is given and keeps what nobody read yet (measured on
 * workerd, 2026-12-24: 40 MB taken in after one read), so a video would fill the isolate. A piece is handed in only
 * once a read has found nothing left of the ones before it. A Worker answers a read that has bytes waiting only on the
 * next turn, so one is let pass before a read is taken to have found nothing.
 */
export async function* unpack(packed: AsyncGenerator<Uint8Array>): AsyncGenerator<Uint8Array> {
  const { readable, writable } = new DecompressionStream('deflate-raw')
  const reader: ReadableStreamDefaultReader<Uint8Array> = readable.getReader()
  const writer: WritableStreamDefaultWriter<Uint8Array> = writable.getWriter()
  let isAllIn = false
  try {
    for (;;) {
      let isAnswered = false
      const answer = reader.read().finally(() => (isAnswered = true))
      await Promise.race([answer, nextTurn()])
      while (!isAnswered && !isAllIn) {
        const piece = await packed.next()
        isAllIn = piece.done === true
        await Promise.race([answer, piece.done ? writer.close() : writer.write(piece.value)])
      }
      const { done, value } = await answer
      if (done) return
      yield value
    }
  } finally {
    // lets go of the unpacker's memory; one that failed says so once more, and has been heard already
    reader.cancel().catch(() => undefined)
  }
}
