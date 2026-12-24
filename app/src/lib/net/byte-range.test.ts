import { describe, expect, it } from 'vitest'

import { partOfStream } from './byte-range'

const TEN = new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])

type Source = { readonly body: ReadableStream<Uint8Array>; readonly taken: () => number; readonly wasLetGo: () => boolean }

/** `bytes` as a stream that hands out `step` of them a read, and counts what it handed out. */
function streamed(bytes: Uint8Array, step: number): Source {
  let at = 0
  let letGo = false
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (at >= bytes.byteLength) return controller.close()
        controller.enqueue(bytes.slice(at, at + step))
        at += step
      },
      cancel() {
        letGo = true
      },
    },
    { highWaterMark: 0 },
  )
  return { body, taken: () => at, wasLetGo: () => letGo }
}

const read = async (body: ReadableStream<Uint8Array>): Promise<number[]> => [...new Uint8Array(await new Response(body).arrayBuffer())]

describe('a part of a file relayed from its whole stream', () => {
  it('is exactly those bytes, however the stream is cut into reads', async () => {
    for (const step of [1, 3, 4, 10, 50]) {
      for (let start = 0; start < 10; start += 1) {
        for (let end = start; end < 10; end += 1) {
          expect(await read(partOfStream(streamed(TEN, step).body, { start, end })), `${start}-${end}, ${step} a read`).toEqual([...TEN.slice(start, end + 1)])
        }
      }
    }
  })

  it('reads no further than its end, and lets the source go there', async () => {
    const source = streamed(TEN, 2)
    await read(partOfStream(source.body, { start: 2, end: 5 }))
    expect([source.taken(), source.wasLetGo()]).toEqual([6, true])
  })

  it('lets the source go when nobody reads it any more', async () => {
    const source = streamed(TEN, 2)
    const part = partOfStream(source.body, { start: 2, end: 9 })
    const reader = part.getReader()
    await reader.read()
    await reader.cancel()
    expect([source.taken(), source.wasLetGo()]).toEqual([4, true])
  })

  it('breaks when the file ends before it does, so nobody takes what came for the whole of it', async () => {
    await expect(read(partOfStream(streamed(TEN, 4).body, { start: 6, end: 15 }))).rejects.toThrow('ended')
  })
})
