import { describe, expect, it } from 'vitest'

import { ArchiveError, listArchive, type ArchiveEntry } from '@/lib/archive'
import { videoBytes, zipOf, type CountedSource, type ZipFile } from '@/test/zip-builder'

import { entryBytes, isDamage } from './entry-bytes'

const VIDEO = videoBytes(9 * 1024 * 1024)

async function opened(extra: Partial<ZipFile> = {}): Promise<{ source: CountedSource; entry: ArchiveEntry }> {
  const source = zipOf([{ name: 'a.mp4', bytes: VIDEO, deflate: true, ...extra }])
  const listing = await listArchive(source)
  if (!listing.ok || !listing.entries[0]) throw new Error('the archive was not listed')
  return { source, entry: listing.entries[0] }
}

const read = async (piece: Blob | Promise<Blob>): Promise<Uint8Array> => new Uint8Array(await (await piece).arrayBuffer())
/** Compared as buffers: `toEqual` on megabytes is slow. */
const isPart = (bytes: Uint8Array, from: number, to: number): boolean => Buffer.from(bytes).equals(Buffer.from(VIDEO.subarray(from, to)))

const readFromTheStart = (source: CountedSource, entry: ArchiveEntry): number => source.reads.filter((one) => one.offset === entry.dataOffset).length

describe('entryBytes', () => {
  it('hands out a deflated video a piece at a time, inflating it once', async () => {
    const { source, entry } = await opened()
    const bytes = entryBytes(source, entry)

    expect(bytes.size).toBe(VIDEO.length)
    expect(isPart(await read(bytes.slice(0, 1_000_000)), 0, 1_000_000)).toBe(true)
    expect(isPart(await read(bytes.slice(1_000_000, 5_000_000)), 1_000_000, 5_000_000)).toBe(true)
    expect(isPart(await read(bytes.slice(5_000_000, VIDEO.length)), 5_000_000, VIDEO.length)).toBe(true)
    expect(readFromTheStart(source, entry)).toBe(1)
  })

  it('goes on from what a server already holds, and goes back when asked', async () => {
    const { source, entry } = await opened()
    const bytes = entryBytes(source, entry)

    expect(isPart(await read(bytes.slice(7_000_000, 7_500_000)), 7_000_000, 7_500_000)).toBe(true)
    expect(isPart(await read(bytes.slice(2_000_000, 2_000_100)), 2_000_000, 2_000_100)).toBe(true)
    expect(readFromTheStart(source, entry)).toBe(2)
  })

  it('never hands out the end of a damaged video', async () => {
    const { source, entry } = await opened({ listed: { crc32: 1 } })
    const bytes = entryBytes(source, entry)

    await expect(read(bytes.slice(0, VIDEO.length))).rejects.toBeInstanceOf(ArchiveError)
  })

  it('reads a video whole to say it is sound, once, and refuses one that is damaged only at its end', async () => {
    const sound = await opened()
    const bytes = entryBytes(sound.source, sound.entry)
    await bytes.check()
    await bytes.check()
    expect(readFromTheStart(sound.source, sound.entry)).toBe(1)

    const damaged = await opened({ listed: { crc32: 1 } })
    const error: unknown = await entryBytes(damaged.source, damaged.entry).check().catch((thrown: unknown) => thrown)
    expect(error).toBeInstanceOf(ArchiveError)
    expect(isDamage(error)).toBe(true)
    expect(isDamage(new ArchiveError('unreadable', 'the disk went away'))).toBe(false)
  })

  it('stops reading a video whole once told to, and does not call it sound', async () => {
    const { source, entry } = await opened()
    const bytes = entryBytes(source, entry)

    await expect(bytes.check(AbortSignal.abort())).rejects.toBeDefined()
    expect(readFromTheStart(source, entry)).toBe(0)

    await bytes.check()
    expect(readFromTheStart(source, entry)).toBe(1)
  })

  it('reads again from the start once closed', async () => {
    const { source, entry } = await opened()
    const bytes = entryBytes(source, entry)
    await read(bytes.slice(0, 10))

    bytes.close()

    expect(isPart(await read(bytes.slice(0, 10)), 0, 10)).toBe(true)
    expect(readFromTheStart(source, entry)).toBe(2)
  })
})
