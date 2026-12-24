import { describe, expect, it, vi } from 'vitest'

import type { ChannelVideo } from '@/lib/templates/content-repost/find'

import { matchArchive } from './match-archive'
import type { ArchiveVideo } from './read-archives'

const file = (name: string, size: number): ArchiveVideo =>
  ({ key: `${name}:${size}`, name, entry: { size }, source: {} }) as unknown as ArchiveVideo

const channel = (videoId: string, title: string, sizeBytes: number, durationMs: number, runId: string | null = null): ChannelVideo => ({
  videoId,
  accountId: 'account-1',
  title,
  picture: null,
  sizeBytes,
  durationMs,
  runId,
})

const noLength = vi.fn(async () => null)

describe('matchArchive', () => {
  it('takes a video of the very size without reading its length', async () => {
    const read = vi.fn(async () => null)

    const [matched] = await matchArchive([file('renamed.mp4', 500)], [channel('one', 'A day', 500, 60_000)], read)

    expect(matched).toMatchObject({ video: { videoId: 'one' }, durationMs: null })
    expect(read).not.toHaveBeenCalled()
  })

  it('reads the length of a file named after a title, and takes it when both agree', async () => {
    const [matched] = await matchArchive([file('A day by the sea.mp4', 700)], [channel('one', 'A day by the sea', 500, 60_000)], async () => 60_400)

    expect(matched).toMatchObject({ video: { videoId: 'one' }, durationMs: 60_400 })
  })

  it.each([
    ['another length', 'A day.mp4', async () => 90_000, 'none'],
    ['the length alone', 'Another name.mp4', async () => 60_000, 'none'],
    ['a length that cannot be read', 'A day.mp4', noLength, 'none'],
  ])('never takes %s', async (_, name, length, why) => {
    const [matched] = await matchArchive([file(name, 700)], [channel('one', 'A day', 500, 60_000)], length)

    expect(matched).toMatchObject({ video: null, why })
  })

  it('refuses two videos that fit one file', async () => {
    const [matched] = await matchArchive([file('x.mp4', 500)], [channel('one', 'A', 500, 1), channel('two', 'B', 500, 1)], noLength)

    expect(matched).toMatchObject({ video: null, why: 'many' })
  })

  it('offers a channel video once, however many files fit it', async () => {
    const matched = await matchArchive([file('a.mp4', 500), file('a (1).mp4', 500)], [channel('one', 'A', 500, 1)], noLength)

    expect(matched.map((one) => one.video?.videoId ?? null)).toEqual(['one', null])
  })
})
