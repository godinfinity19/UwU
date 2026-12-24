import { listArchive, type ArchiveEntry, type ArchiveProblem, type ArchiveSource } from '@/lib/archive'
import type { MessageKey } from '@/lib/messages'

/**
 * ── What a Takeout archive holds, read on the person's own computer ──────────
 *
 * Takeout names its folders and files in the account's own language, so nothing is found by a folder's name: a video
 * is a file of a video's type. Each part of a large export is a zip of its own, so the parts are read one by one, and
 * a part left behind is told by their numbers. The one thing the names cannot say is how many there are in all.
 */

export type ArchiveVideo = {
  /** the same file in the same export, whichever download of it was brought */
  readonly key: string
  readonly name: string
  readonly source: ArchiveSource
  readonly entry: ArchiveEntry
}

export type ArchivesRead =
  | { readonly ok: true; readonly videos: readonly ArchiveVideo[] }
  /** `fileName` is the file the sentence is about, or null when it is about them all */
  | { readonly ok: false; readonly key: MessageKey; readonly fileName: string | null; readonly part?: number }

const VIDEO_NAME = /\.(mp4|m4v|mov|avi|mkv|webm|flv|wmv|3gp|3gpp|mpg|mpeg|mpeg4|ts|mts|m2ts|ogv)$/i
/** `takeout-…-001.zip`, with the number a browser adds to a second download. */
const PART_NAME = /^(.*)-(\d{3})(?: \(\d+\))?\.zip$/i

const PROBLEM_WORDS: Record<ArchiveProblem, MessageKey> = {
  'not-an-archive': 'takeout.bad.notZip',
  incomplete: 'takeout.bad.incomplete',
  'part-of-several': 'takeout.bad.split',
  'list-too-long': 'takeout.bad.tooMany',
  'false-list': 'takeout.bad.damaged',
  'overlapping-entries': 'takeout.bad.damaged',
  'unsafe-name': 'takeout.bad.name',
  unsupported: 'takeout.bad.packed',
  'larger-than-listed': 'takeout.bad.damaged',
  'smaller-than-listed': 'takeout.bad.damaged',
  'wrong-checksum': 'takeout.bad.damaged',
  'damaged-data': 'takeout.bad.damaged',
  unreadable: 'takeout.bad.unreadable',
}

export const sourceOfFile = (file: Blob): ArchiveSource => ({
  length: file.size,
  read: async (offset, length) => new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
})

/** The lowest number a set of parts lacks, or null when every set runs from 1 without a gap. */
function missingPart(names: readonly string[]): number | null {
  const sets = new Map<string, Set<number>>()
  for (const name of names) {
    const part = PART_NAME.exec(name)
    if (!part) continue
    const [, set = '', number = ''] = part
    sets.set(set, (sets.get(set) ?? new Set()).add(Number(number)))
  }
  for (const numbers of sets.values()) {
    for (let number = 1; number <= Math.max(...numbers); number += 1) if (!numbers.has(number)) return number
  }
  return null
}

function videoOf(source: ArchiveSource, entry: ArchiveEntry): ArchiveVideo[] {
  const name = entry.name.slice(entry.name.lastIndexOf('/') + 1)
  return VIDEO_NAME.test(name) ? [{ key: `${name}:${entry.size}:${entry.crc32}`, name, source, entry }] : []
}

export async function readArchives(files: readonly File[]): Promise<ArchivesRead> {
  const part = missingPart(files.map((file) => file.name))
  if (part !== null) return { ok: false, key: 'takeout.bad.missingPart', fileName: null, part }

  const videos = new Map<string, ArchiveVideo>()
  for (const file of files) {
    const source = sourceOfFile(file)
    const listing = await listArchive(source)
    if (!listing.ok) return { ok: false, key: PROBLEM_WORDS[listing.error.problem], fileName: file.name }
    for (const video of listing.entries.flatMap((entry) => videoOf(source, entry))) videos.set(video.key, video)
  }
  if (videos.size === 0) return { ok: false, key: 'takeout.bad.noVideos', fileName: null }
  return { ok: true, videos: [...videos.values()] }
}
