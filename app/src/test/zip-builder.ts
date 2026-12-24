/**
 * ── Zip archives built by hand, for the archive reader's tests ───────────────
 *
 * Every archive is laid out byte by byte from the format's own description (PKWARE's APPNOTE), and its checksums and
 * its deflated bytes come from Node's zlib, so nothing here shares a line with the reader it tests. What the list at
 * the end says of a file, and what the end record says of the list, can each be overridden: that is how a hostile
 * archive is made. A run of zeros is kept as its length, so an archive past 4 GB costs no memory.
 */

import { crc32, deflateRawSync } from 'node:zlib'

import type { ArchiveSource } from '@/lib/archive'

/** Bytes, or a run of zeros named by its length (its checksum is written as 0: it is there to be passed over). */
type Piece = Uint8Array | { readonly zeros: number }

/** What the list at the end says of a file. */
type Listed = {
  /** The four bytes that say an entry of the list begins. */
  readonly mark: number
  readonly name: string | Uint8Array
  readonly flags: number
  readonly method: number
  readonly crc32: number
  readonly packedSize: number
  readonly size: number
  readonly disk: number
  readonly headerOffset: number
  /** How long a comment is said to follow the entry; none ever does. */
  readonly commentSize: number
  /** The extra field as it stands, in place of the zip64 one the numbers would need. */
  readonly extra?: Uint8Array
}

/** What the end record says of the list. */
type End = {
  /** Where the zip64 record is said to be, the four bytes it begins with, and how long it says it is. */
  readonly recordOffset: number
  readonly recordMark: number
  readonly recordSize: number
  readonly disk: number
  /** The part the list is said to begin in, and how many of its entries this part is said to list. */
  readonly listDisk: number
  readonly countHere: number
  readonly count: number
  readonly directorySize: number
  readonly directoryOffset: number
}

export type ZipFile = {
  readonly name: string
  readonly bytes: Piece
  readonly deflate?: boolean
  /** The file's sizes and checksum follow its data, as a writer that streams leaves them, and its own header says zero. */
  readonly descriptor?: boolean
  /** The four bytes that say the file's own header begins, in place of the true ones. */
  readonly ownMark?: number
  /** How the file's own header says it is packed, in place of the truth. */
  readonly ownMethod?: number
  /** Bytes of extra field in the file's own header, which the list never mentions. */
  readonly localExtra?: number
  /** The file's sizes and place are written in a zip64 field even though they would fit without one. */
  readonly zip64?: boolean
  /** What the list says in place of the truth. */
  readonly listed?: Partial<Listed>
}

export type ZipOptions = {
  readonly comment?: Uint8Array
  /** The end record is written in the zip64 form as well. */
  readonly zip64?: boolean
  /** What the end record says in place of the truth. */
  readonly end?: Partial<End>
  /** The archive is only its end record and this much of nothing where the list should be. */
  readonly directory?: Piece
}

/** An archive that keeps count of what was read of it. */
export type CountedSource = ArchiveSource & { readonly reads: { readonly offset: number; readonly length: number }[] }

const U16_MAX = 0xffff
const U32_MAX = 0xffffffff
const UTF8_NAME = 1 << 11
const HAS_DESCRIPTOR = 1 << 3

const lengthOf = (piece: Piece): number => (piece instanceof Uint8Array ? piece.byteLength : piece.zeros)

/** Little-endian fields one after another, each as `[bytes it takes, value]`. */
function fields(...values: readonly (readonly [2 | 4 | 8, number])[]): Uint8Array {
  const out = Buffer.alloc(values.reduce((total, [size]) => total + size, 0))
  let at = 0
  for (const [size, value] of values) {
    if (size === 8) out.writeBigUInt64LE(BigInt(value), at)
    else out.writeUIntLE(value, at, size)
    at += size
  }
  return out
}

const join = (...parts: readonly Uint8Array[]): Uint8Array => new Uint8Array(Buffer.concat(parts))

function localHeader(file: ZipFile, truth: Listed): Uint8Array {
  const known = !file.descriptor
  const name = Buffer.from(file.name)
  const extra = new Uint8Array(file.localExtra ?? 0)
  return join(
    fields([4, file.ownMark ?? 0x04034b50], [2, 20], [2, truth.flags], [2, file.ownMethod ?? truth.method], [4, 0]),
    fields([4, known ? truth.crc32 : 0]),
    fields([4, known ? Math.min(truth.packedSize, U32_MAX) : 0]),
    fields([4, known ? Math.min(truth.size, U32_MAX) : 0]),
    fields([2, name.byteLength], [2, extra.byteLength]),
    name,
    extra,
  )
}

function listEntry(listed: Listed, zip64: boolean): Uint8Array {
  const name = typeof listed.name === 'string' ? Buffer.from(listed.name) : listed.name
  const isWide = (value: number) => zip64 || value >= U32_MAX
  const wide = [listed.size, listed.packedSize, listed.headerOffset].filter(isWide)
  const zip64Field = wide.length ? fields([2, 1], [2, wide.length * 8]) : new Uint8Array()
  const extra = listed.extra ?? join(zip64Field, ...wide.map((value) => fields([8, value])))
  const narrow = (value: number) => (isWide(value) ? U32_MAX : value)
  return join(
    fields([4, listed.mark], [2, 20], [2, 20], [2, listed.flags], [2, listed.method], [4, 0]),
    fields([4, listed.crc32], [4, narrow(listed.packedSize)], [4, narrow(listed.size)]),
    fields([2, name.byteLength], [2, extra.byteLength], [2, listed.commentSize], [2, listed.disk], [2, 0], [4, 0]),
    fields([4, narrow(listed.headerOffset)]),
    name,
    extra,
  )
}

function endRecords(end: End, zip64: boolean, comment: Uint8Array): Uint8Array {
  const wide = zip64
    ? join(
        fields([4, end.recordMark], [8, end.recordSize], [2, 45], [2, 45], [4, end.disk], [4, end.listDisk]),
        fields([8, end.countHere], [8, end.count], [8, end.directorySize], [8, end.directoryOffset]),
        fields([4, 0x07064b50], [4, 0], [8, end.recordOffset], [4, end.disk + 1]),
      )
    : new Uint8Array()
  const narrow = (count: number) => Math.min(count, U16_MAX)
  return join(
    wide,
    fields([4, 0x06054b50], [2, end.disk], [2, end.listDisk], [2, narrow(end.countHere)], [2, narrow(end.count)]),
    fields([4, Math.min(end.directorySize, U32_MAX)], [4, Math.min(end.directoryOffset, U32_MAX)]),
    fields([2, comment.byteLength]),
    comment,
  )
}

/** The archive of these files, whole and true unless the overrides say otherwise. */
export function zipOf(files: readonly ZipFile[], options: ZipOptions = {}): CountedSource {
  const pieces: Piece[] = []
  let at = 0
  const put = (piece: Piece): void => {
    pieces.push(piece)
    at += lengthOf(piece)
  }

  const list = files.map((file) => {
    const whole = file.bytes instanceof Uint8Array ? file.bytes : null
    const packed = file.deflate && whole ? new Uint8Array(deflateRawSync(whole)) : file.bytes
    const truth: Listed = {
      mark: 0x02014b50,
      name: file.name,
      flags: UTF8_NAME | (file.descriptor ? HAS_DESCRIPTOR : 0),
      method: file.deflate ? 8 : 0,
      crc32: whole ? crc32(whole) : 0,
      packedSize: lengthOf(packed),
      size: lengthOf(file.bytes),
      disk: 0,
      headerOffset: at,
      commentSize: 0,
    }
    put(localHeader(file, truth))
    put(packed)
    if (file.descriptor) put(fields([4, 0x08074b50], [4, truth.crc32], [4, truth.packedSize], [4, truth.size]))
    return listEntry({ ...truth, ...file.listed }, file.zip64 ?? false)
  })

  const directoryOffset = at
  const directory = options.directory ?? join(...list)
  put(directory)
  const end: End = {
    recordOffset: at,
    recordMark: 0x06064b50,
    recordSize: 44,
    disk: 0,
    listDisk: 0,
    count: files.length,
    countHere: options.end?.count ?? files.length,
    directorySize: lengthOf(directory),
    directoryOffset,
    ...options.end,
  }
  put(endRecords(end, options.zip64 ?? false, options.comment ?? new Uint8Array()))
  return sourceOf(pieces)
}

/** Bytes laid end to end, read like an archive, with every read written down. */
export function sourceOf(pieces: readonly Piece[]): CountedSource {
  const total = pieces.reduce((sum, piece) => sum + lengthOf(piece), 0)
  const reads: { offset: number; length: number }[] = []
  const read = async (offset: number, length: number): Promise<Uint8Array> => {
    reads.push({ offset, length })
    // past its end a file gives fewer bytes than it was asked for, never made-up ones
    const out = new Uint8Array(Math.max(0, Math.min(length, total - offset)))
    let start = 0
    for (const piece of pieces) {
      const end = start + lengthOf(piece)
      const from = Math.max(offset, start)
      const to = Math.min(offset + length, end)
      if (piece instanceof Uint8Array && from < to) out.set(piece.subarray(from - start, to - start), from - offset)
      start = end
    }
    return out
  }
  return { length: total, read, reads }
}

/** Bytes no compressor makes smaller, the same for the same seed: a video, as far as an archive can tell. */
export function videoBytes(size: number, seed = 1): Uint8Array {
  const words = new Uint32Array(Math.ceil(size / 4))
  let state = seed
  for (let index = 0; index < words.length; index += 1) {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    words[index] = state >>> 0
  }
  return new Uint8Array(words.buffer, 0, size)
}
