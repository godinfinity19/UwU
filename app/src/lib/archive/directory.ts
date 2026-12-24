import { ArchiveError } from './error'
import { readUint64, viewOf } from './source'

export type PackingMethod = 'stored' | 'deflated'

/** One entry as the list gives it: everything but where its data begins, which only the header in front of it says. */
export type ListedFile = {
  readonly name: string
  /** The name as it is written, to be found again in front of the file's data. */
  readonly nameBytes: Uint8Array
  readonly method: PackingMethod
  readonly packedSize: number
  readonly size: number
  readonly crc32: number
  readonly headerOffset: number
}

const ENTRY_HEAD = 0x02014b50
const ENTRY_HEAD_SIZE = 46
const ENCRYPTED = 1
const ZIP64_FIELD = 1
const U32_MAX = 0xffffffff

/** The ways of packing that are read here, each by the number the format gives it. */
export const METHODS: ReadonlyMap<number, PackingMethod> = new Map([
  [0, 'stored'],
  [8, 'deflated'],
])

/** Deflate's best: 258 bytes out of two bits. A file listed as larger than that lies. */
const DEFLATE_RATIO_MAX = 1032

/** A name that climbs (`..`), starts at a root or a drive, is written with Windows' separator, or hides characters. */
// eslint-disable-next-line no-control-regex -- reason: control characters are what it looks for
const UNSAFE_NAME = /^$|^\/|^[a-z]:|\\|(^|\/)\.\.(\/|$)|[\u0000-\u001f\u007f]/i

const falseList = (index: number, what: string): ArchiveError => new ArchiveError('false-list', `Entry ${index} of the list ${what}.`)

/** The name as text. Google marks its names as UTF-8; an unmarked one is read as that too, and refused when it is not. */
function readName(bytes: Uint8Array, index: number): string {
  let name: string
  try {
    name = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes)
  } catch (cause) {
    throw new ArchiveError('unsafe-name', `The name of entry ${index} is not UTF-8 text.`, { cause })
  }
  if (UNSAFE_NAME.test(name)) throw new ArchiveError('unsafe-name', `The name of entry ${index} is a path out of its folder.`)
  return name
}

/** What the zip64 field among an entry's extra ones holds: nothing when there is none. */
function zip64Field(extra: Uint8Array): DataView {
  const view = viewOf(extra)
  for (let at = 0; at + 4 <= extra.byteLength; ) {
    const end = at + 4 + view.getUint16(at + 2, true)
    if (view.getUint16(at, true) === ZIP64_FIELD) return viewOf(extra.subarray(at + 4, end))
    at = end
  }
  return viewOf(new Uint8Array())
}

/** Numbers that may be written wide: one that says it does not fit is the next number of the zip64 field. */
function wideReader(extra: Uint8Array, index: number): (narrow: number) => number {
  let at = 0
  return (narrow) => {
    if (narrow !== U32_MAX) return narrow
    const field = zip64Field(extra)
    if (at + 8 > field.byteLength) throw falseList(index, 'has a size it does not say')
    at += 8
    return readUint64(field, at - 8)
  }
}

function readMethod(view: DataView, at: number, index: number): PackingMethod {
  const method = METHODS.get(view.getUint16(at + 10, true))
  const isEncrypted = (view.getUint16(at + 8, true) & ENCRYPTED) !== 0
  if (!method || isEncrypted) throw new ArchiveError('unsupported', `Entry ${index} is under a password or packed another way.`)
  return method
}

/** Reads the entry at `at`, and where the next one begins. */
function readEntry(list: Uint8Array, at: number, index: number): { readonly file: ListedFile; readonly next: number } {
  const view = viewOf(list)
  const nameAt = at + ENTRY_HEAD_SIZE
  if (nameAt > list.byteLength || view.getUint32(at, true) !== ENTRY_HEAD) throw falseList(index, 'is not one')
  const extraAt = nameAt + view.getUint16(at + 28, true)
  const commentAt = extraAt + view.getUint16(at + 30, true)
  if (view.getUint16(at + 34, true) !== 0) throw new ArchiveError('part-of-several', `Entry ${index} begins in another part.`)

  const nameBytes = list.subarray(nameAt, extraAt)
  const name = readName(nameBytes, index)
  const method = readMethod(view, at, index)
  // the zip64 field holds only what did not fit, in this order
  const wide = wideReader(list.subarray(extraAt, commentAt), index)
  const size = wide(view.getUint32(at + 24, true))
  const packedSize = wide(view.getUint32(at + 20, true))
  const headerOffset = wide(view.getUint32(at + 42, true))
  const isPossible = method === 'stored' ? size === packedSize : size <= packedSize * DEFLATE_RATIO_MAX
  if (!isPossible) throw falseList(index, 'has a size its packed bytes cannot hold')
  return {
    file: { name, nameBytes, method, packedSize, size, crc32: view.getUint32(at + 16, true), headerOffset },
    next: commentAt + view.getUint16(at + 32, true),
  }
}

/** The entries of the list, in its order: as many as it was said to hold, and not a byte after them. */
export function parseList(list: Uint8Array, count: number): readonly ListedFile[] {
  const files: ListedFile[] = []
  let at = 0
  while (files.length < count) {
    const { file, next } = readEntry(list, at, files.length)
    files.push(file)
    at = next
  }
  // an entry said to be longer than the list ends past it, and is caught here too
  if (at !== list.byteLength) throw new ArchiveError('false-list', `The ${count} entries of the list do not end where it does.`)
  return files
}
