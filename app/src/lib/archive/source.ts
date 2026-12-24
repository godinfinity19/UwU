import { ArchiveError } from './error'

/**
 * An archive wherever it lies: how long it is, and a way to read `length` of its bytes from `offset`. A slice of the
 * file a person chose in the browser, a ranged request to a signed address in the control plane.
 */
export type ArchiveSource = {
  readonly length: number
  readonly read: (offset: number, length: number) => Promise<Uint8Array>
}

/** Exactly the bytes asked for, or `unreadable`: a file that changed since and a cut answer both come back short. */
export async function readExactly(source: ArchiveSource, offset: number, length: number): Promise<Uint8Array> {
  let bytes: Uint8Array
  try {
    bytes = await source.read(offset, length)
  } catch (cause) {
    throw new ArchiveError('unreadable', `The ${length} bytes at ${offset} could not be read.`, { cause })
  }
  if (bytes.byteLength === length) return bytes
  throw new ArchiveError('unreadable', `${bytes.byteLength} bytes came back for the ${length} at ${offset}.`)
}

/** The bytes as numbers can be read out of them. */
export function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
}

/** A 64-bit field. Past 2^53 it loses its last digits, never its size: no archive's length comes near it. */
export function readUint64(view: DataView, at: number): number {
  return Number(view.getBigUint64(at, true))
}
