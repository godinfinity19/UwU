import { ArchiveError } from './error'
import { readExactly, readUint64, viewOf, type ArchiveSource } from './source'

/** Where an archive's list lies, and how many entries it says it holds. */
export type ListPlace = {
  readonly count: number
  readonly offset: number
  readonly size: number
}

/** The end record, in its older form or the zip64 one. */
type EndRecord = ListPlace & {
  readonly disk: number
  readonly listDisk: number
  /** The entries listed in this part: all of them, unless the archive is split. */
  readonly countHere: number
}

const LOCAL_HEAD = 0x04034b50
const SPLIT_MARK = 0x08074b50
const END_RECORD = 0x06054b50
const END_RECORD_SIZE = 22
const ZIP64_RECORD = 0x06064b50
const ZIP64_RECORD_SIZE = 56
const ZIP64_LOCATOR = 0x07064b50
const ZIP64_LOCATOR_SIZE = 20
const U16_MAX = 0xffff
const U32_MAX = 0xffffffff

/** The end record, the longest comment that may follow it, and the zip64 records that may stand before it. */
const TAIL_SIZE = ZIP64_RECORD_SIZE + ZIP64_LOCATOR_SIZE + END_RECORD_SIZE + U16_MAX

/** A Takeout of YouTube holds a few hundred files. A list past either ceiling is refused before it is read. */
const ENTRIES_MAX = 10_000
const LIST_SIZE_MAX = 8 * 1024 * 1024

/** Where the end record begins in the archive's last bytes: the last one whose comment ends where the archive does. */
function findEndRecord(tail: DataView): number {
  for (let at = tail.byteLength - END_RECORD_SIZE; at >= 0; at -= 1) {
    if (tail.getUint32(at, true) !== END_RECORD) continue
    if (at + END_RECORD_SIZE + tail.getUint16(at + 20, true) === tail.byteLength) return at
  }
  return -1
}

/** What a file without an end record is, told by how it begins. */
async function withoutEndRecord(source: ArchiveSource): Promise<ArchiveError> {
  const mark = source.length < 4 ? 0 : viewOf(await readExactly(source, 0, 4)).getUint32(0, true)
  if (mark === SPLIT_MARK) return new ArchiveError('part-of-several', 'The file begins as the first part of a split archive.')
  if (mark === LOCAL_HEAD) return new ArchiveError('incomplete', 'The file begins as an archive and has no end record.')
  return new ArchiveError('not-an-archive', 'The file neither begins nor ends as an archive.')
}

function olderRecord(tail: DataView, at: number): EndRecord {
  return {
    disk: tail.getUint16(at + 4, true),
    listDisk: tail.getUint16(at + 6, true),
    countHere: tail.getUint16(at + 8, true),
    count: tail.getUint16(at + 10, true),
    size: tail.getUint32(at + 12, true),
    offset: tail.getUint32(at + 16, true),
  }
}

/** The zip64 record a locator points at, which must end where the locator begins. */
function zip64Record(tail: DataView, at: number, locatorAt: number): EndRecord {
  const fits = at >= 0 && at + ZIP64_RECORD_SIZE <= locatorAt
  if (!fits || tail.getUint32(at, true) !== ZIP64_RECORD || at + 12 + readUint64(tail, at + 4) !== locatorAt) {
    throw new ArchiveError('false-list', 'The zip64 end record is not where the archive says.')
  }
  return {
    disk: tail.getUint32(at + 16, true),
    listDisk: tail.getUint32(at + 20, true),
    countHere: readUint64(tail, at + 24),
    count: readUint64(tail, at + 32),
    size: readUint64(tail, at + 40),
    offset: readUint64(tail, at + 48),
  }
}

/** Refuses two records that name two lists: another reader would find other files in the same archive. */
function refuseDisagreement(older: EndRecord, wide: EndRecord): void {
  const agrees = (field: keyof EndRecord, unsaid: number) => older[field] === unsaid || older[field] === wide[field]
  const agreed =
    (['disk', 'listDisk', 'countHere', 'count'] as const).every((field) => agrees(field, U16_MAX)) &&
    (['size', 'offset'] as const).every((field) => agrees(field, U32_MAX))
  if (!agreed) throw new ArchiveError('false-list', 'The two end records name two lists.')
}

/** Refuses what cannot be read from here, before a byte of the list is. */
function checkPlace(record: EndRecord, recordOffset: number): ListPlace {
  const { count, size, offset } = record
  if (record.disk !== 0 || record.listDisk !== 0 || record.countHere !== count) {
    throw new ArchiveError('part-of-several', 'The end record is that of a split archive.')
  }
  if (count > ENTRIES_MAX || size > LIST_SIZE_MAX) {
    throw new ArchiveError('list-too-long', `The list is said to hold ${count} entries in ${size} bytes.`)
  }
  if (offset + size !== recordOffset) {
    throw new ArchiveError('false-list', 'The list does not end where the end record begins.')
  }
  return { count, size, offset }
}

/** Reads the archive's last bytes and finds where its list is. */
export async function findList(source: ArchiveSource): Promise<ListPlace> {
  const tailSize = Math.min(source.length, TAIL_SIZE)
  const tailOffset = source.length - tailSize
  const tail = viewOf(await readExactly(source, tailOffset, tailSize))
  const at = findEndRecord(tail)
  if (at < 0) throw await withoutEndRecord(source)

  const older = olderRecord(tail, at)
  const locatorAt = at - ZIP64_LOCATOR_SIZE
  if (locatorAt < 0 || tail.getUint32(locatorAt, true) !== ZIP64_LOCATOR) return checkPlace(older, tailOffset + at)

  const wideAt = readUint64(tail, locatorAt + 8) - tailOffset
  const wide = zip64Record(tail, wideAt, locatorAt)
  refuseDisagreement(older, wide)
  return checkPlace(wide, tailOffset + wideAt)
}
