import { describe, expect, it } from 'vitest'

import { videoBytes, zipOf, type ZipFile, type ZipOptions } from '@/test/zip-builder'

import { readArchives } from './read-archives'

const VIDEOS = 'Takeout/YouTube وYouTube Music/الفيديوهات'

async function fileOf(name: string, files: readonly ZipFile[], options?: ZipOptions): Promise<File> {
  const source = zipOf(files, options)
  return new File([await source.read(0, source.length)], name)
}

const clip = (name: string, size = 200, extra: Partial<ZipFile> = {}): ZipFile => ({ name: `${VIDEOS}/${name}`, bytes: videoBytes(size), ...extra })

describe('readArchives', () => {
  it('finds the videos by their type, whatever language the folders are named in', async () => {
    const archive = await fileOf('takeout-20261222T101010Z-001.zip', [
      clip('رحلة البحر.mp4', 300, { deflate: true, descriptor: true }),
      clip('Talk.MOV', 120),
      { name: 'Takeout/YouTube وYouTube Music/بيانات/النصوص.csv', bytes: new TextEncoder().encode('id,title') },
      { name: 'Takeout/archive_browser.html', bytes: new TextEncoder().encode('<html>') },
    ])

    const read = await readArchives([archive])

    expect(read.ok && read.videos.map((video) => [video.name, video.entry.size])).toEqual([
      ['رحلة البحر.mp4', 300],
      ['Talk.MOV', 120],
    ])
  })

  it('reads every part of a set, and takes a video brought twice once', async () => {
    const one = await fileOf('takeout-20261222T101010Z-1-001.zip', [clip('a.mp4', 100)])
    const two = await fileOf('takeout-20261222T101010Z-1-002.zip', [clip('b.mp4', 110)])
    const again = await fileOf('takeout-20261222T101010Z-1-002 (1).zip', [clip('b.mp4', 110)])

    const read = await readArchives([two, one, again])

    expect(read.ok && read.videos.map((video) => video.name).sort()).toEqual(['a.mp4', 'b.mp4'])
  })

  it.each([
    [['takeout-20261222T101010Z-002.zip'], 1],
    [['takeout-20261222T101010Z-001.zip', 'takeout-20261222T101010Z-003.zip'], 2],
    [['takeout-20261222T101010Z-1-002.zip', 'takeout-20261222T101010Z-1-003.zip'], 1],
  ])('names the missing part of %j', async (names, part) => {
    const files = await Promise.all(names.map((name) => fileOf(name, [clip('a.mp4')])))

    expect(await readArchives(files)).toEqual({ ok: false, key: 'takeout.bad.missingPart', fileName: null, part })
  })

  it('does not ask two different exports to be one set', async () => {
    const first = await fileOf('takeout-20261222T101010Z-001.zip', [clip('a.mp4')])
    const second = await fileOf('takeout-20261101T090000Z-001.zip', [clip('b.mp4', 90)])

    expect((await readArchives([first, second])).ok).toBe(true)
  })

  it.each([
    ['a video that is no zip', async () => new File([videoBytes(5_000)], 'holiday.mp4'), 'takeout.bad.notZip'],
    ['a download cut short', async () => new File([(await (await fileOf('x.zip', [clip('a.mp4', 9_000)])).arrayBuffer()).slice(0, 4_000)], 'x.zip'), 'takeout.bad.incomplete'],
    ['an archive split by another tool', () => fileOf('x.zip', [clip('a.mp4')], { end: { disk: 1, listDisk: 1 } }), 'takeout.bad.split'],
    ['a list of a million entries', () => fileOf('x.zip', [clip('a.mp4')], { zip64: true, end: { count: 1_000_000, countHere: 1_000_000 } }), 'takeout.bad.tooMany'],
    ['a list that lies about sizes', () => fileOf('x.zip', [clip('a.mp4', 200, { listed: { packedSize: 4_000_000 } })]), 'takeout.bad.damaged'],
    ['a name that climbs out of the archive', () => fileOf('x.zip', [{ name: '../a.mp4', bytes: videoBytes(10) }]), 'takeout.bad.name'],
    ['a packing this reader has none of', () => fileOf('x.zip', [clip('a.mp4', 200, { listed: { method: 12 }, ownMethod: 12 })]), 'takeout.bad.packed'],
  ])('says %s in one sentence, with the file it is about', async (_, make, key) => {
    const file = await make()

    expect(await readArchives([file])).toEqual({ ok: false, key, fileName: file.name })
  })

  it('says a file the computer will not let us read', async () => {
    const gone = { name: 'x.zip', size: 100, slice: () => ({ arrayBuffer: () => Promise.reject(new DOMException('gone', 'NotReadableError')) }) } as unknown as File

    expect(await readArchives([gone])).toEqual({ ok: false, key: 'takeout.bad.unreadable', fileName: 'x.zip' })
  })

  it('says an archive with no video in it has none', async () => {
    const archive = await fileOf('takeout-20261222T101010Z-001.zip', [{ name: 'Takeout/a.csv', bytes: new TextEncoder().encode('id') }])

    expect(await readArchives([archive])).toEqual({ ok: false, key: 'takeout.bad.noVideos', fileName: null })
  })
})
