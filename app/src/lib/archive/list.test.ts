import { crc32 } from 'node:zlib'

import { describe, expect, it } from 'vitest'

import { sourceOf, videoBytes, zipOf, type CountedSource, type ZipFile } from '@/test/zip-builder'

import { listArchive, type ArchiveEntry, type ArchiveProblem, type ArchiveSource } from './index'

const bytesRead = (source: CountedSource): number => source.reads.reduce((total, read) => total + read.length, 0)

async function entriesOf(source: CountedSource): Promise<readonly ArchiveEntry[]> {
  const listed = await listArchive(source)
  if (!listed.ok) throw listed.error
  return listed.entries
}

describe('listing an archive', () => {
  it('says each file’s name, method, sizes, checksum and where its data begins', async () => {
    const video = videoBytes(5_000)
    const words = Buffer.from('id,title\n'.repeat(200))

    const [stored, deflated, ...rest] = await entriesOf(
      zipOf([
        { name: 'a.mp4', bytes: video },
        { name: 'list.csv', bytes: words, deflate: true },
      ]),
    )

    // a file's own header is 30 bytes and its name; the second starts where the first one's data ends
    expect(stored).toEqual({
      name: 'a.mp4',
      method: 'stored',
      packedSize: 5_000,
      size: 5_000,
      crc32: crc32(video),
      dataOffset: 35,
    })
    expect(deflated).toMatchObject({ name: 'list.csv', method: 'deflated', size: 1_800, crc32: crc32(words) })
    expect(deflated?.packedSize).toBeLessThan(100)
    expect(deflated?.dataOffset).toBe(5_035 + 38)
    expect(rest).toEqual([])
  })

  it('finds the data of a file whose sizes follow it and whose own header is longer than the list says', async () => {
    const [entry] = await entriesOf(
      zipOf([{ name: 'a.mp4', bytes: videoBytes(700), deflate: true, descriptor: true, localExtra: 28 }]),
    )

    expect(entry).toMatchObject({ size: 700, crc32: crc32(videoBytes(700)), dataOffset: 30 + 5 + 28 })
  })

  it('gives names in the account’s own language, folders and all, and leaves out the folders themselves', async () => {
    const folder = 'Takeout/YouTube وYouTube Music/الفيديوهات/'

    const entries = await entriesOf(
      zipOf([
        { name: folder, bytes: new Uint8Array() },
        { name: `${folder}أغنية العيد.mp4`, bytes: videoBytes(10) },
      ]),
    )

    expect(entries.map((entry) => entry.name)).toEqual([`${folder}أغنية العيد.mp4`])
  })

  it('reads a list written in the zip64 form', async () => {
    const files: ZipFile[] = [
      { name: 'a.mp4', bytes: videoBytes(300), zip64: true },
      { name: 'b.csv', bytes: Buffer.from('id\n'.repeat(90)), deflate: true, zip64: true },
    ]

    const entries = await entriesOf(zipOf(files, { zip64: true }))

    expect(entries.map(({ name, size, dataOffset }) => ({ name, size, dataOffset }))).toEqual([
      { name: 'a.mp4', size: 300, dataOffset: 35 },
      { name: 'b.csv', size: 270, dataOffset: 335 + 35 },
    ])
  })

  it('lists ten videos in 6 GB by reading less than a hundredth of a percent of them', async () => {
    const files = Array.from({ length: 10 }, (_, index) => ({ name: `video ${index}.mp4`, bytes: { zeros: 600_000_000 } }))
    const archive = zipOf(files, { zip64: true })

    const entries = await entriesOf(archive)

    expect(entries).toHaveLength(10)
    // nine videos and their headers of 41 bytes, then the tenth’s own header: past what 32 bits can say
    expect(entries[9]?.dataOffset).toBe(9 * 600_000_041 + 41)
    expect(bytesRead(archive)).toBeLessThan(archive.length / 10_000)
  })

  it('lists ten videos in 15 MB by reading less than one percent of them', async () => {
    const files = Array.from({ length: 10 }, (_, index) => ({
      name: `${index}.mp4`,
      bytes: videoBytes(1_500_000, index + 1),
      deflate: true,
      descriptor: true,
    }))
    const archive = zipOf(files)

    expect(await entriesOf(archive)).toHaveLength(10)
    expect(bytesRead(archive)).toBeLessThan(archive.length / 100)
  })

  it('finds the end record behind a comment that holds the mark of another one', async () => {
    const comment = Buffer.concat([Buffer.from([0x50, 0x4b, 5, 6]), Buffer.alloc(60, 7)])

    expect(await entriesOf(zipOf([{ name: 'a.mp4', bytes: videoBytes(10) }], { comment }))).toHaveLength(1)
  })

  it('lists nothing in an archive that holds nothing', async () => {
    expect(await entriesOf(zipOf([]))).toEqual([])
  })
})

const video = (name = 'a.mp4'): ZipFile => ({ name, bytes: videoBytes(400) })
const listedAs = (listed: ZipFile['listed'], file = video()): CountedSource => zipOf([{ ...file, listed }, video('b.mp4')])
/** A file whose packed bytes could hold 4 GB, so that only what the list leaves out is wrong with it. */
const large: ZipFile = { name: 'a.mp4', bytes: videoBytes(4_300_000), deflate: true }
const cutTo = (archive: CountedSource, length: number): ArchiveSource => ({ length, read: archive.read })

describe('refusing an archive', () => {
  it.each<[string, ArchiveSource, ArchiveProblem]>([
    ['a file that is not a zip', sourceOf([videoBytes(90_000)]), 'not-an-archive'],
    ['a file shorter than any zip', sourceOf([Buffer.from('PK')]), 'not-an-archive'],
    ['an empty file', sourceOf([]), 'not-an-archive'],
    ['a download that was cut short', cutTo(zipOf([video()]), 300), 'incomplete'],

    ['the last part of a split archive', zipOf([video()], { end: { disk: 2 } }), 'part-of-several'],
    ['the last part of a split zip64 archive', zipOf([video()], { zip64: true, end: { disk: 2 } }), 'part-of-several'],
    ['the first part of a split archive', sourceOf([Buffer.from('PK\x07\x08PK\x03\x04'), videoBytes(900)]), 'part-of-several'],
    ['a file that begins in another part', listedAs({ disk: 1 }), 'part-of-several'],

    ['a list that names more files than it holds', zipOf([video()], { end: { count: 2 } }), 'false-list'],
    ['a list that names fewer files than it holds', zipOf([video(), video('b.mp4')], { end: { count: 1 } }), 'false-list'],
    ['a list that is not one', zipOf([], { directory: videoBytes(92), end: { count: 1 } }), 'false-list'],
    ['a list said to be past the end', zipOf([video()], { end: { directoryOffset: 900_000 } }), 'false-list'],
    ['a list that does not end where the end record begins', zipOf([video()], { end: { directorySize: 40 } }), 'false-list'],
    ['a zip64 end record that is told another list', zip64Disagreeing(), 'false-list'],
    ['a zip64 end record said to be past the end', zipOf([video()], { zip64: true, end: { recordOffset: 9_000 } }), 'false-list'],
    ['a zip64 end record that is not one', zipOf([video()], { zip64: true, end: { recordMark: 7 } }), 'false-list'],
    ['a zip64 end record of another length', zipOf([video()], { zip64: true, end: { recordSize: 60 } }), 'false-list'],
    ['a list with something else among its entries', listedAs({ mark: 7 }), 'false-list'],
    ['a list whose last entry goes on past it', zipOf([{ ...video(), listed: { commentSize: 9 } }]), 'false-list'],
    ['a stored file whose two sizes differ', listedAs({ size: 4_000 }), 'false-list'],
    ['a file larger than its packed bytes can hold', listedAs({ size: 5_000_000 }, { ...video(), deflate: true }), 'false-list'],
    ['a file that runs into the list', zipOf([{ ...video(), listed: { packedSize: 460, size: 460 } }]), 'false-list'],
    ['a file that begins where none does', listedAs({ headerOffset: 3, packedSize: 90, size: 90 }), 'false-list'],
    ['a file its own header calls by another name', listedAs({ name: 'c.mp4' }), 'false-list'],
    ['a file its own header gives a longer name', listedAs({ name: 'a.mp4' }, video('a.mp4x')), 'false-list'],
    ['a file with no header of its own', zipOf([{ ...video(), ownMark: 7 }]), 'false-list'],
    ['a file its own header packs another way', listedAs({ method: 8 }), 'false-list'],
    ['a zip64 size that is nowhere', listedAs({ size: 0xffffffff, extra: new Uint8Array() }, large), 'false-list'],
    ['a zip64 size that is cut short', listedAs({ size: 0xffffffff, extra: Uint8Array.of(1, 0, 8, 0, 144, 1) }, large), 'false-list'],

    ['two entries over the same bytes', zipOf([video(), { ...video('b.mp4'), listed: { headerOffset: 0, name: 'a.mp4' } }]), 'overlapping-entries'],
    ['an entry that runs into the next', listedAs({ packedSize: 480, size: 480 }), 'overlapping-entries'],
    ['an entry that its own longer header pushes into the next', listedAs({ packedSize: 420, size: 420 }, { ...video(), localExtra: 24 }), 'overlapping-entries'],

    ['a name that climbs out of its folder', zipOf([video('Takeout/../../a.mp4')]), 'unsafe-name'],
    ['a name from the root', zipOf([video('/etc/a.mp4')]), 'unsafe-name'],
    ['a name with a Windows path', zipOf([video('..\\a.mp4')]), 'unsafe-name'],
    ['a name on a drive', zipOf([video('C:a.mp4')]), 'unsafe-name'],
    ['a name with a hidden end', zipOf([video('a.mp4\0.txt')]), 'unsafe-name'],
    ['a file with no name', zipOf([video('')]), 'unsafe-name'],
    ['a name that is not text', listedAs({ name: Uint8Array.of(0x61, 0xff, 0x2e, 0x6d, 0x34) }), 'unsafe-name'],

    ['a file under a password', listedAs({ flags: 1 }), 'unsupported'],
    ['a file packed another way than the two', listedAs({ method: 14 }), 'unsupported'],
  ])('refuses %s', async (_what, source, problem) => {
    expect(await problemOf(source)).toBe(problem)
  })

  it('refuses a million entries before it reads their list', async () => {
    const archive = zipOf([], { zip64: true, directory: { zeros: 46_000_000 }, end: { count: 1_000_000 } })

    expect(await problemOf(archive)).toBe('list-too-long')
    expect(bytesRead(archive)).toBeLessThan(70_000)
  })

  it('refuses more entries than it lists, however short their list', async () => {
    const archive = zipOf([], { directory: { zeros: 1_000_000 }, end: { count: 20_000 } })

    expect(await problemOf(archive)).toBe('list-too-long')
  })

  it('refuses a list of a few entries that is too large to read', async () => {
    const archive = zipOf([], { directory: { zeros: 46_000_000 }, end: { count: 3 } })

    expect(await problemOf(archive)).toBe('list-too-long')
    expect(bytesRead(archive)).toBeLessThan(70_000)
  })

  it('refuses entries over one another before it looks at any of them', async () => {
    const files = Array.from({ length: 500 }, () => ({ ...video(), listed: { headerOffset: 0 } }))
    const archive = zipOf(files)

    expect(await problemOf(archive)).toBe('overlapping-entries')
    expect(archive.reads).toHaveLength(2)
  })

  it('stops reading at the first file that is not as listed', async () => {
    const files = Array.from({ length: 200 }, (_, index) => video(`${index}.mp4`))
    const archive = zipOf([{ ...video('x.mp4'), listed: { name: 'y.mp4' } }, ...files])

    expect(await problemOf(archive)).toBe('false-list')
    await new Promise((resolve) => setTimeout(resolve, 5))
    expect(archive.reads.length).toBeLessThan(10)
  })

  it('says an archive could not be read, and keeps why out of the words', async () => {
    const lost = new Error('403 from https://storage.example/archive.zip?signature=abc')
    const listed = await listArchive({ length: 5_000, read: () => Promise.reject(lost) })

    if (listed.ok) throw new Error('It was listed.')
    expect(listed.error.problem).toBe('unreadable')
    expect(listed.error.cause).toBe(lost)
    expect(listed.error.message).not.toContain('signature')
  })

  it('says so when a read answers with fewer bytes than it was asked for', async () => {
    const archive = zipOf([video()])
    const short = { length: archive.length, read: async (offset: number, length: number) => archive.read(offset, length - 1) }

    expect(await problemOf(short)).toBe('unreadable')
  })
})

async function problemOf(source: ArchiveSource): Promise<ArchiveProblem | 'listed'> {
  const listed = await listArchive(source)
  return listed.ok ? 'listed' : listed.error.problem
}

/** An archive whose two end records name two lists: a reader of the older record would see other files. */
function zip64Disagreeing(): ArchiveSource {
  const archive = zipOf([video(), video('b.mp4')], { zip64: true })
  // the older record counts its entries twice, 14 and 12 bytes before the archive’s end
  const counts = [archive.length - 14, archive.length - 12]
  const read = async (offset: number, length: number): Promise<Uint8Array> => {
    const bytes = await archive.read(offset, length)
    for (const place of counts) if (place >= offset && place < offset + length) bytes[place - offset] = 1
    return bytes
  }
  return { length: archive.length, read }
}
