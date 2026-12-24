import type { ChannelVideo, FindRefusal } from '@/lib/templates/content-repost/find'
import { fileTitleKeys, judgePage, matchKind, titleKey } from '@/lib/youtube/match'

import type { ArchiveVideo } from './read-archives'

/**
 * Which video of the person's channels each file of an archive is, by the judge the field uses (`lib/youtube/match`),
 * on their own computer: the channel is walked once, and no file's name or size is sent anywhere to be matched.
 */

export type Matched = { readonly file: ArchiveVideo; readonly durationMs: number | null } & (
  | { readonly video: ChannelVideo; readonly why: null }
  /** `twice`: another file of the archive is that video already */
  | { readonly video: null; readonly why: FindRefusal | 'twice' }
)

/** How long a file's video is, or null when it cannot be told. */
export type ReadLength = (file: ArchiveVideo) => Promise<number | null>

function judge(file: ArchiveVideo, durationMs: number | null, channel: readonly ChannelVideo[]) {
  const facts = { name: file.name, sizeBytes: file.entry.size, durationMs }
  const page = channel.map((video) => ({ video, match: matchKind(facts, video) }))
  return judgePage<ChannelVideo>(page, { studio: [], length: false }, true)
}

/** Whether a file is named after a video's title, so its length is worth reading: that costs unpacking it. */
function isNamedAfter(file: ArchiveVideo, channel: readonly ChannelVideo[]): boolean {
  const keys = fileTitleKeys(file.name)
  return channel.some((video) => keys.includes(titleKey(video.title)))
}

async function matchOne(file: ArchiveVideo, channel: readonly ChannelVideo[], lengthOf: ReadLength): Promise<Matched> {
  let durationMs: number | null = null
  let verdict = judge(file, durationMs, channel)
  if (verdict.kind !== 'found' && isNamedAfter(file, channel)) {
    durationMs = await lengthOf(file)
    verdict = judge(file, durationMs, channel)
  }
  if (verdict.kind === 'found') return { file, durationMs, video: verdict.video, why: null }
  return { file, durationMs, video: null, why: verdict.kind === 'refused' ? verdict.why : 'none' }
}

/** One file at a time: reading a length unpacks a video, and two at once would hold the computer. */
export async function matchArchive(files: readonly ArchiveVideo[], channel: readonly ChannelVideo[], lengthOf: ReadLength): Promise<readonly Matched[]> {
  const matched: Matched[] = []
  const taken = new Set<string>()
  for (const file of files) {
    const one = await matchOne(file, channel, lengthOf)
    const videoId = one.video?.videoId
    matched.push(videoId && taken.has(videoId) ? { file, durationMs: one.durationMs, video: null, why: 'twice' } : one)
    if (videoId) taken.add(videoId)
  }
  return matched
}
