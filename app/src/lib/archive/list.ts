import { inLanes, LANE_WIDTH } from '@/lib/net/lanes'

import { METHODS, parseList, type ListedFile, type PackingMethod } from './directory'
import { findList } from './end-record'
import { ArchiveError } from './error'
import { readExactly, viewOf, type ArchiveSource } from './source'

/** One file an archive holds. Plain data: it can be kept, or sent to where the file will be opened. */
export type ArchiveEntry = {
  /** As the archive has it, folders and all, in the account's own language. */
  readonly name: string
  readonly method: PackingMethod
  /** The bytes it takes in the archive, from `dataOffset`. */
  readonly packedSize: number
  /** The bytes the file itself has. */
  readonly size: number
  readonly crc32: number
  /** Where in the archive its data begins. */
  readonly dataOffset: number
}

export type ArchiveListing =
  | { readonly ok: true; readonly entries: readonly ArchiveEntry[] }
  | { readonly ok: false; readonly error: ArchiveError }

/** The bytes an entry takes, its own header with them. */
type Span = { readonly start: number; readonly end: number }

const LOCAL_HEAD = 0x04034b50
const LOCAL_HEAD_SIZE = 30

/** Refuses an entry that reaches into the next one, or into the list. */
function refuseOverlaps(spans: readonly Span[], listOffset: number): void {
  const inPlace = [...spans].sort((one, other) => one.start - other.start)
  inPlace.forEach(({ end }, index) => {
    if (end > listOffset) throw new ArchiveError('false-list', 'An entry is said to run into the list.')
    if (end > (inPlace[index + 1]?.start ?? listOffset)) {
      throw new ArchiveError('overlapping-entries', 'Two entries are said to take the same bytes.')
    }
  })
}

/** Whether the header in front of a file's data is the one the list spoke of. */
function isHeaderOf(file: ListedFile, header: Uint8Array): boolean {
  const view = viewOf(header)
  return (
    view.getUint32(0, true) === LOCAL_HEAD &&
    METHODS.get(view.getUint16(8, true)) === file.method &&
    view.getUint16(26, true) === file.nameBytes.byteLength &&
    file.nameBytes.every((byte, index) => header[LOCAL_HEAD_SIZE + index] === byte)
  )
}

/** Where a file's data begins, which only the header in front of it says: its extra field is not the list's. */
async function findData(source: ArchiveSource, file: ListedFile): Promise<number> {
  const headSize = LOCAL_HEAD_SIZE + file.nameBytes.byteLength
  const header = await readExactly(source, file.headerOffset, headSize)
  if (!isHeaderOf(file, header)) throw new ArchiveError('false-list', `No such file begins at ${file.headerOffset}.`)
  return file.headerOffset + headSize + viewOf(header).getUint16(28, true)
}

/** Where each file's data begins, a few reads at a time, and none more once one of them failed. */
async function findAllData(source: ArchiveSource, files: readonly ListedFile[]): Promise<readonly number[]> {
  let isRefused = false
  return inLanes(files, LANE_WIDTH, async (file) => {
    if (isRefused) return 0
    try {
      return await findData(source, file)
    } catch (error) {
      isRefused = true
      throw error
    }
  })
}

async function readEntries(source: ArchiveSource): Promise<readonly ArchiveEntry[]> {
  const place = await findList(source)
  const files = parseList(await readExactly(source, place.offset, place.size), place.count)
  // once with the least each entry can take, so that a hostile list costs no read of its files
  const leastSpan = ({ headerOffset, nameBytes, packedSize }: ListedFile): Span => ({
    start: headerOffset,
    end: headerOffset + LOCAL_HEAD_SIZE + nameBytes.byteLength + packedSize,
  })
  refuseOverlaps(files.map(leastSpan), place.offset)

  const starts = await findAllData(source, files)
  const entries = files.map(({ name, method, packedSize, size, crc32 }, index) => ({
    name,
    method,
    packedSize,
    size,
    crc32,
    dataOffset: starts[index]!,
  }))
  const span = ({ dataOffset, packedSize }: ArchiveEntry, index: number): Span => ({
    start: files[index]!.headerOffset,
    end: dataOffset + packedSize,
  })
  refuseOverlaps(entries.map(span), place.offset)
  return entries.filter((entry) => !entry.name.endsWith('/'))
}

/**
 * What the archive holds, in the order of its own list. It reads the list at the archive's end and the header in front
 * of each file, never a file's data. Every refusal comes back as an answer with its `problem`; nothing is thrown.
 */
export async function listArchive(source: ArchiveSource): Promise<ArchiveListing> {
  try {
    return { ok: true, entries: await readEntries(source) }
  } catch (error) {
    if (error instanceof ArchiveError) return { ok: false, error }
    throw error
  }
}
