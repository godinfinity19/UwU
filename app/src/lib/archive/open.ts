import { crc32 } from './crc32'
import { ArchiveError } from './error'
import type { ArchiveEntry } from './list'
import { readExactly, type ArchiveSource } from './source'
import { unpack } from './unpack'

/** What one read asks for: a large video is some hundred reads, and no more than a few MB of it is ever held. */
const READ_SIZE = 4 * 1024 * 1024

/**
 * What is handed on, and to the unpacker, at a time. It unpacks a whole piece before anyone can say stop, and deflate
 * makes up to 1,032 bytes of one: 16 KiB is 16 MB at the worst, where a whole read would be 4 GB.
 */
const PIECE_SIZE = 16 * 1024

/** The entry's bytes as they lie in the archive. */
async function* packedBytes(source: ArchiveSource, entry: ArchiveEntry): AsyncGenerator<Uint8Array> {
  const end = entry.dataOffset + entry.packedSize
  for (let at = entry.dataOffset; at < end; at += READ_SIZE) {
    const read = await readExactly(source, at, Math.min(READ_SIZE, end - at))
    for (let from = 0; from < read.byteLength; from += PIECE_SIZE) yield read.subarray(from, from + PIECE_SIZE)
  }
}

/**
 * The file's bytes, held to the entry. The last piece read is kept back until another follows it, or the data ends with
 * the size and the checksum listed: until then nothing says the file is over, and whoever sends it on with that size as
 * its length is done the moment the last byte leaves.
 */
async function* checked(bytes: AsyncGenerator<Uint8Array>, entry: ArchiveEntry): AsyncGenerator<Uint8Array> {
  let size = 0
  let sum = 0
  let held: Uint8Array | undefined
  for await (const piece of bytes) {
    size += piece.byteLength
    if (size > entry.size) throw new ArchiveError('larger-than-listed', `The file goes on after its ${entry.size} bytes.`)
    sum = crc32(piece, sum)
    if (held) yield held
    held = piece
  }
  if (size < entry.size) throw new ArchiveError('smaller-than-listed', `The file ends at byte ${size} of ${entry.size}.`)
  if (sum !== entry.crc32) throw new ArchiveError('wrong-checksum', 'The file is not the one the list took the checksum of.')
  if (held) yield held
}

/**
 * One listed file as a stream of its own bytes, unpacked, read from the archive only as fast as the stream is.
 *
 * It ends well only when the file is whole and has the size and the checksum its entry names; otherwise it fails with
 * an `ArchiveError`, and its last piece is never handed over. So whoever sends the bytes on with the entry's size as
 * their length never completes a wrong file.
 */
export function openEntry(source: ArchiveSource, entry: ArchiveEntry): ReadableStream<Uint8Array> {
  const packed = packedBytes(source, entry)
  const file = checked(entry.method === 'stored' ? packed : unpack(packed), entry)
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const { done, value } = await file.next()
        if (done) controller.close()
        else controller.enqueue(value)
      } catch (error) {
        if (error instanceof ArchiveError) throw error
        throw new ArchiveError('damaged-data', 'The packed bytes of the file cannot be unpacked.', { cause: error })
      }
    },
    async cancel() {
      await file.return(undefined)
    },
  })
}
