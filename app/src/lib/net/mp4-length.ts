/**
 * The length of an MP4 file that came as a stream with none said, learnt from its first bytes (W-202).
 *
 * A file is a row of boxes, each opening with its own size and four letters (ISO/IEC 14496-12, 4.2). One written with
 * its index first (ffmpeg's `+faststart`, which the media service gives every clip) ends with the box that holds the
 * picture and the sound, `mdat`, so its size is known once that box begins: about a hundred kilobytes into a clip of
 * a minute and a half.
 */

/** A file and its length, null when neither its first bytes nor its end said one. */
export type Measured = { readonly body: ReadableStream<Uint8Array>; readonly length: number | null }

/** How far into a file its last box is looked for: an index of four megabytes is an hour of video. */
const HEAD_BYTES_MAX = 4 * 1024 * 1024
/** How many boxes are walked to it: the media service's files hold four in all. */
const BOXES_MAX = 16
/** A box's size and letters; a size of 1 says that eight more bytes hold the real one. */
const BOX_HEAD = 8
const WIDE_BOX_HEAD = 16

/** The length a file's first bytes say, how many of them it takes to go on, or null when they never will. */
type Said = { readonly length: number } | { readonly needs: number } | null

/** What the first bytes of a file say of its length. */
function lengthSaidBy(head: Uint8Array): Said {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
  let hasIndex = false
  let at = 0
  for (let box = 0; box < BOXES_MAX; box += 1) {
    if (at + BOX_HEAD > head.byteLength) return { needs: at + BOX_HEAD }
    const type = String.fromCharCode(...head.subarray(at + 4, at + BOX_HEAD))
    if (box === 0 && type !== 'ftyp') return null
    let size = view.getUint32(at)
    if (size === 1) {
      if (at + WIDE_BOX_HEAD > head.byteLength) return { needs: at + WIDE_BOX_HEAD }
      size = Number(view.getBigUint64(at + BOX_HEAD))
    }
    // a size of 0 runs to the file's end, and one under its own head is no box
    if (size < BOX_HEAD || !Number.isSafeInteger(at + size)) return null
    if (type === 'mdat') return hasIndex ? { length: at + size } : null
    if (type === 'moov') hasIndex = true
    at += size
  }
  return null
}

/** Pieces of a file laid end to end, `size` bytes in all. */
function joined(pieces: readonly Uint8Array[], size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  let at = 0
  for (const piece of pieces) {
    bytes.set(piece, at)
    at += piece.byteLength
  }
  return bytes
}

/** What was read of a stream, then the rest of it, as one stream; the source is let go of when this one is. */
function resumed(read: Uint8Array[], reader: ReadableStreamDefaultReader<Uint8Array>): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        const { done, value } = read.length > 0 ? { done: false, value: read.shift() } : await reader.read()
        if (done || !value) controller.close()
        else controller.enqueue(value)
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  )
}

/**
 * The file in `source`, whole, with its length: read no further than the head of its last box, or its end when that
 * comes first. Null when the source broke before either.
 */
export async function measured(source: ReadableStream<Uint8Array>): Promise<Measured | null> {
  const reader = source.getReader()
  const read: Uint8Array[] = []
  let size = 0
  let needs = BOX_HEAD
  try {
    while (needs <= HEAD_BYTES_MAX) {
      const { done, value } = await reader.read()
      if (done) return { body: resumed(read, reader), length: size }
      read.push(value)
      size += value.byteLength
      if (size < needs) continue
      const said = lengthSaidBy(joined(read, size))
      if (said === null || 'length' in said) return { body: resumed(read, reader), length: said?.length ?? null }
      needs = said.needs
    }
    return { body: resumed(read, reader), length: null }
  } catch {
    return null
  }
}
