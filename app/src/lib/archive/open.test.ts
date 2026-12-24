import { constants, crc32, deflateRawSync } from 'node:zlib'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { videoBytes, zipOf, type CountedSource, type ZipFile } from '@/test/zip-builder'

import { ArchiveError, listArchive, openEntry, type ArchiveEntry, type ArchiveSource } from './index'

const MIB = 1024 * 1024

async function entryOf(source: ArchiveSource, index = 0): Promise<ArchiveEntry> {
  const listed = await listArchive(source)
  if (!listed.ok) throw listed.error
  return listed.entries[index]!
}

/** A file read to its end: the bytes handed over, and what stopped it when something did. */
async function readOut(stream: ReadableStream<Uint8Array>): Promise<{ readonly bytes: Uint8Array; readonly error?: unknown }> {
  const pieces: Uint8Array[] = []
  const reader = stream.getReader()
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return { bytes: Buffer.concat(pieces) }
      pieces.push(value)
    }
  } catch (error) {
    return { bytes: Buffer.concat(pieces), error }
  }
}

/** The first file of an archive of one, opened and read out. */
async function readOnly(file: ZipFile): ReturnType<typeof readOut> {
  const archive = zipOf([file])
  return readOut(openEntry(archive, await entryOf(archive)))
}

const problemOf = (error: unknown): unknown => (error instanceof ArchiveError ? error.problem : error)
const same = (one: Uint8Array, other: Uint8Array): boolean => Buffer.compare(one, other) === 0

describe('opening one file of an archive', () => {
  afterEach(() => vi.unstubAllGlobals())

  const video = videoBytes(5 * MIB + 7)

  it.each<[string, Omit<ZipFile, 'name' | 'bytes'>]>([
    ['stored', {}],
    ['deflated', { deflate: true }],
    ['deflated, its sizes after it', { deflate: true, descriptor: true, localExtra: 9 }],
    ['deflated, in the zip64 form', { deflate: true, zip64: true }],
  ])('gives the bytes of a file that was %s', async (_how, how) => {
    const read = await readOnly({ name: 'a.mp4', bytes: video, ...how })

    expect(read.error).toBeUndefined()
    expect(same(read.bytes, video)).toBe(true)
  })

  it.each([false, true])('gives nothing of an empty file, and no error (deflated: %s)', async (deflate) => {
    expect(await readOnly({ name: 'a.txt', bytes: new Uint8Array(), deflate })).toEqual({ bytes: Buffer.alloc(0) })
  })

  it('reads the bytes of that file and of no other', async () => {
    const videos = Array.from({ length: 10 }, (_, index) => videoBytes(200_000, index + 1))
    const archive = zipOf(videos.map((bytes, index) => ({ name: `${index}.mp4`, bytes, deflate: true })))
    const entry = await entryOf(archive, 6)
    archive.reads.length = 0

    const read = await readOut(openEntry(archive, entry))

    expect(same(read.bytes, videos[6]!)).toBe(true)
    expect(archive.reads).toEqual([{ offset: entry.dataOffset, length: entry.packedSize }])
  })

  it('reads on only as fast as it is read from, and stops when it is let go', async () => {
    const archive = zipOf([{ name: 'a.mp4', bytes: videoBytes(40 * MIB), deflate: true }])
    const entry = await entryOf(archive)
    archive.reads.length = 0

    const reader = openEntry(archive, entry).getReader()
    await reader.read()
    await settled()
    const readAhead = archive.reads.length
    const bytesAhead = archive.reads.reduce((total, read) => total + read.length, 0)
    await reader.cancel()
    await settled()

    expect(bytesAhead).toBeLessThanOrEqual(8 * MIB)
    expect(archive.reads).toHaveLength(readAhead)
  })

  it('lets go of the unpacker when it is let go', async () => {
    const unpacker = eagerUnpacker()
    vi.stubGlobal('DecompressionStream', unpacker.DecompressionStream)
    const archive = zipOf([{ name: 'a.mp4', bytes: videoBytes(MIB), ownMethod: 8, listed: { method: 8 } }])
    const reader = openEntry(archive, await entryOf(archive)).getReader()
    await reader.read()

    await reader.cancel()

    expect(unpacker.isLetGo()).toBe(true)
  })

  it('hands an unpacker that takes everything no more than was read, as a Worker’s would', async () => {
    const bytes = videoBytes(MIB)
    const unpacker = eagerUnpacker()
    vi.stubGlobal('DecompressionStream', unpacker.DecompressionStream)

    const read = await readOnly({ name: 'a.mp4', bytes, ownMethod: 8, listed: { method: 8 } })

    expect(same(read.bytes, bytes)).toBe(true)
    expect(unpacker.mostHeld()).toBeLessThanOrEqual(16 * 1024)
  })
})

describe('a file that is not what its archive said', () => {
  const words = Buffer.from('id,title\n'.repeat(60_000))
  const listedAs = (listed: ZipFile['listed'], deflate = true): ZipFile => ({ name: 'a.csv', bytes: words, deflate, listed })

  it('stops a file that inflates past its size, and hands over nothing past it', async () => {
    const read = await readOnly({ name: 'a.mp4', bytes: new Uint8Array(64 * MIB), deflate: true, listed: { size: 100_000 } })

    expect(problemOf(read.error)).toBe('larger-than-listed')
    expect(read.bytes.byteLength).toBeLessThanOrEqual(100_000)
  })

  // whoever sends the file on with its size as the length is done the moment the last byte of that size leaves
  it('keeps back the end of a file that goes on after its size, though the checksum fits', async () => {
    const start = words.subarray(0, 64 * 1024)

    const read = await readOnly(listedAs({ size: start.byteLength, crc32: crc32(start) }))

    expect(problemOf(read.error)).toBe('larger-than-listed')
    expect(read.bytes.byteLength).toBeLessThan(start.byteLength)
  })

  it('keeps back the end of a file whose packed bytes stop before they say they are done', async () => {
    const unfinished = deflateRawSync(words, { finishFlush: constants.Z_SYNC_FLUSH })
    const listed = { method: 8, size: words.byteLength, crc32: crc32(words) }

    const read = await readOnly({ name: 'a.csv', bytes: unfinished, ownMethod: 8, listed })

    expect(problemOf(read.error)).toBe('damaged-data')
    expect(read.bytes.byteLength).toBeLessThan(words.byteLength)
  })

  it('refuses a file that ends before its size', async () => {
    expect(problemOf((await readOnly(listedAs({ size: words.byteLength + 1 }))).error)).toBe('smaller-than-listed')
  })

  it.each([false, true])('refuses a file with another checksum before it is whole (deflated: %s)', async (deflate) => {
    const read = await readOnly(listedAs({ crc32: 1 }, deflate))

    expect(problemOf(read.error)).toBe('wrong-checksum')
    expect(read.bytes.byteLength).toBeLessThan(words.byteLength)
  })

  it('refuses an empty file that is listed with a checksum', async () => {
    expect(problemOf((await readOnly({ name: 'a', bytes: new Uint8Array(), listed: { crc32: 1 } })).error)).toBe('wrong-checksum')
  })

  it('says packed bytes that are not deflate’s are damaged', async () => {
    const read = await readOnly({ name: 'a.mp4', bytes: videoBytes(9_000), ownMethod: 8, listed: { method: 8 } })

    expect(problemOf(read.error)).toBe('damaged-data')
  })

  it('says packed bytes that end too soon are damaged', async () => {
    const archive = zipOf([{ name: 'a.csv', bytes: words, deflate: true }])
    const entry = await entryOf(archive)

    const read = await readOut(openEntry(archive, { ...entry, packedSize: entry.packedSize - 6 }))

    expect(problemOf(read.error)).toBe('damaged-data')
  })

  it.each([false, true])('says the bytes could not be read, not that they are damaged (deflated: %s)', async (deflate) => {
    const lost = new Error('connection reset')
    const archive = zipOf([{ name: 'a.mp4', bytes: videoBytes(9 * MIB), deflate }])
    const entry = await entryOf(archive)

    const read = await readOut(openEntry(losing(archive, entry.dataOffset + 5 * MIB, lost), entry))

    expect(problemOf(read.error)).toBe('unreadable')
    expect((read.error as Error).cause).toBe(lost)
    expect(read.bytes.byteLength).toBeGreaterThan(0)
  })
})

/** Long enough for anything that would still read to have done so. */
const settled = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 50))

/**
 * An unpacker with workerd's manners, measured on 2026-12-24: it takes a piece whatever it still holds, gives 4,096
 * bytes a read, and answers a read a little later even when it has the bytes. It hands on what it is given as it is.
 */
function eagerUnpacker() {
  const held: Uint8Array[] = []
  let isClosed = false
  let isLetGo = false
  let most = 0
  let onChange: () => void = () => undefined
  const read = async (): Promise<ReadableStreamReadResult<Uint8Array>> => {
    for (let tick = 0; tick < 3; tick += 1) await null
    while (held.length === 0 && !isClosed) await new Promise<void>((resolve) => (onChange = resolve))
    const value = held.shift()
    return value ? { done: false, value } : { done: true, value: undefined }
  }
  const write = async (piece: Uint8Array): Promise<void> => {
    for (let at = 0; at < piece.byteLength; at += 4096) held.push(piece.subarray(at, at + 4096))
    most = Math.max(most, held.reduce((total, part) => total + part.byteLength, 0))
    onChange()
    // whoever waited for these bytes hears of them before the writer does
    await new Promise((resolve) => setImmediate(resolve))
  }
  const close = async (): Promise<void> => {
    isClosed = true
    onChange()
  }
  class DecompressionStream {
    readonly readable = { getReader: () => ({ read, cancel: async () => void (isLetGo = true) }) }
    readonly writable = { getWriter: () => ({ write, close }) }
  }
  return { DecompressionStream, mostHeld: () => most, isLetGo: () => isLetGo }
}

/** An archive whose line breaks at the first read that passes `place`. */
function losing(archive: CountedSource, place: number, why: Error): ArchiveSource {
  const read = (offset: number, length: number) => (offset + length > place ? Promise.reject(why) : archive.read(offset, length))
  return { length: archive.length, read }
}
