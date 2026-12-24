import { describe, expect, it } from 'vitest'

import { measured } from './mp4-length'

/** A box of an MP4 file: its size, its four letters, and what it holds. */
function box(type: string, holds: number, size = holds + 8): Uint8Array {
  const bytes = new Uint8Array(holds + 8).fill(7)
  new DataView(bytes.buffer).setUint32(0, size)
  bytes.set(new TextEncoder().encode(type), 4)
  return bytes
}

const file = (...boxes: Uint8Array[]): Uint8Array => new Uint8Array(boxes.flatMap((one) => [...one]))
/** As ffmpeg writes one with `+faststart`: the index, eight bytes to spare, then the picture and the sound. */
const FASTSTART = file(box('ftyp', 24), box('moov', 300), box('free', 0), box('mdat', 500))

type Source = { readonly body: ReadableStream<Uint8Array>; readonly taken: () => number; readonly wasLetGo: () => boolean }

/** `bytes` as a stream that hands out `step` of them a read, and counts what it handed out. */
function streamed(bytes: Uint8Array, step: number, failsAt = Number.POSITIVE_INFINITY): Source {
  let at = 0
  let letGo = false
  const body = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (at >= failsAt) throw new Error('the engine went away')
        if (at >= bytes.byteLength) return controller.close()
        controller.enqueue(bytes.slice(at, at + step))
        at = Math.min(at + step, bytes.byteLength)
      },
      cancel() {
        letGo = true
      },
    },
    { highWaterMark: 0 },
  )
  return { body, taken: () => at, wasLetGo: () => letGo }
}

const read = async (body: ReadableStream<Uint8Array>): Promise<Uint8Array> => new Uint8Array(await new Response(body).arrayBuffer())

describe('the length of an MP4 file, learnt from its first bytes (W-202)', () => {
  it('is where its last box ends, known before the picture is read, and every byte still leaves in order', async () => {
    for (const step of [1, 7, 16, 100, 333, 350, 10_000]) {
      const source = streamed(FASTSTART, step)
      const found = await measured(source.body)
      expect(found?.length, `${step} a read`).toBe(FASTSTART.byteLength)
      // the index and the head of what follows it, and at most one more read
      expect(source.taken()).toBeLessThanOrEqual(Math.max(32 + 308 + 8 + 16 + step, step))
      expect(await read(found?.body as ReadableStream<Uint8Array>), `${step} a read`).toEqual(FASTSTART)
    }
  })

  it('is read from a box of a size past four gigabytes too, as such a box says it', async () => {
    const wide = box('mdat', 100, 1)
    new DataView(wide.buffer).setBigUint64(8, 5_000_000_000n)
    const found = await measured(streamed(file(box('ftyp', 24), box('moov', 300), wide), 64).body)
    expect(found?.length).toBe(32 + 308 + 5_000_000_000)
  })

  it('is not guessed: a file whose index is last, that is no MP4, or whose boxes do not add up, says none and is passed on as it came', async () => {
    const files = {
      'an index at the end': file(box('ftyp', 24), box('mdat', 500), box('moov', 300)),
      'not an MP4': new Uint8Array(500).fill(3),
      'a picture that runs to the end': file(box('ftyp', 24), box('moov', 300), box('mdat', 500, 0)),
      'a box smaller than its own head': file(box('ftyp', 24), box('moov', 300, 4), box('mdat', 500)),
      'a size no file has': file(box('ftyp', 24), box('moov', 300), (() => {
        const absurd = box('mdat', 100, 1)
        new DataView(absurd.buffer).setBigUint64(8, 2n ** 63n)
        return absurd
      })()),
    }
    for (const [what, bytes] of Object.entries(files)) {
      const found = await measured(streamed(bytes, 50).body)
      expect(found?.length, what).toBeNull()
      expect(await read(found?.body as ReadableStream<Uint8Array>), what).toEqual(bytes)
    }
  })

  it('is given up at the first read of a file that does not open as an MP4 does, so what it holds is not kept waiting', async () => {
    const source = streamed(file(box('styp', 300), box('moov', 300), box('mdat', 500)), 64)
    expect((await measured(source.body))?.length).toBeNull()
    expect(source.taken()).toBe(64)
  })

  it('is looked for in the first four megabytes, and no further', async () => {
    const MEGABYTE = 1024 * 1024
    const source = streamed(file(box('ftyp', 24), box('moov', 6 * MEGABYTE), box('mdat', 10)), MEGABYTE)
    expect((await measured(source.body))?.length).toBeNull()
    expect(source.taken()).toBeLessThanOrEqual(5 * MEGABYTE)
  })

  it('is not looked for past sixteen boxes, nor past an index said to be larger than those four megabytes', async () => {
    const many = file(box('ftyp', 24), ...Array.from({ length: 20 }, () => box('free', 0)), box('moov', 300), box('mdat', 500))
    expect((await measured(streamed(many, 64).body))?.length).toBeNull()
    const huge = streamed(file(box('ftyp', 24), box('moov', 5000, 2 ** 31), box('mdat', 10)), 64)
    expect((await measured(huge.body))?.length).toBeNull()
    expect(huge.taken()).toBe(64)
  })

  it('is what was read of a file that ended first', async () => {
    const cut = FASTSTART.slice(0, 200)
    const found = await measured(streamed(cut, 64).body)
    expect(found?.length).toBe(200)
    expect(await read(found?.body as ReadableStream<Uint8Array>)).toEqual(cut)
  })

  it('is null for a stream that broke before it was learnt, and the source is let go of with what is passed on', async () => {
    expect(await measured(streamed(FASTSTART, 64, 128).body)).toBeNull()
    const source = streamed(FASTSTART, 64)
    await (await measured(source.body))?.body.cancel()
    expect(source.wasLetGo()).toBe(true)
  })
})
