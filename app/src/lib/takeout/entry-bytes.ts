import { ArchiveError, openEntry, type ArchiveEntry, type ArchiveSource } from '@/lib/archive'
import type { ByteSource } from '@/lib/templates/content-repost/source-file'

/**
 * A video inside an archive, read as a file is: by the piece. A packed video cannot be read from the middle, so it is
 * unpacked in order, and only what is asked for is held. Going back unpacks from the start again. The archive holds
 * its last piece back until the size and checksum are right, so a damaged video is never read to its end.
 */

export type EntryBytes = ByteSource & {
  /**
   * Unpack it all once, keeping none of it, and reject with why it cannot be sent: the damage a checksum tells is known
   * only at a file's end, when most of it would have gone. Asked again, a sound one is not read again.
   */
  readonly check: (signal?: AbortSignal) => Promise<void>
  readonly close: () => void
}

/** Whether a read failed for what the archive holds, which no other try will mend, not for the computer's own reasons. */
export const isDamage = (error: unknown): boolean => error instanceof ArchiveError && error.problem !== 'unreadable'

type Held = {
  readonly reader: ReadableStreamDefaultReader<Uint8Array>
  /** unpacked and not yet passed: these bytes begin at `from` */
  chunks: Uint8Array[]
  from: number
  length: number
}

function open(source: ArchiveSource, entry: ArchiveEntry): Held {
  return { reader: openEntry(source, entry).getReader(), chunks: [], from: 0, length: 0 }
}

/** Forget what lies before `offset`: no piece before it will be asked for again. */
function passed(held: Held, offset: number): void {
  let first = held.chunks[0]
  while (first && held.from + first.byteLength <= offset) {
    held.chunks.shift()
    held.from += first.byteLength
    held.length -= first.byteLength
    first = held.chunks[0]
  }
}

async function readUpTo(held: Held, from: number, to: number): Promise<Blob> {
  passed(held, from)
  while (held.from + held.length < to) {
    const { done, value } = await held.reader.read()
    if (done) break
    held.chunks.push(value)
    held.length += value.byteLength
    passed(held, from)
  }
  const start = from - held.from
  return new Blob(held.chunks as BlobPart[]).slice(start, start + (to - from))
}

async function readThrough(source: ArchiveSource, entry: ArchiveEntry, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted()
  const reader = openEntry(source, entry).getReader()
  try {
    while (!(await reader.read()).done) signal?.throwIfAborted()
  } finally {
    // one that failed says so once more, and has been heard already
    reader.cancel().catch(() => undefined)
  }
}

export function entryBytes(source: ArchiveSource, entry: ArchiveEntry): EntryBytes {
  let held: Held | null = null
  let isSound = false
  const close = (): void => {
    void held?.reader.cancel().catch(() => undefined)
    held = null
  }
  return {
    size: entry.size,
    slice: (from, to) => {
      if (held && from < held.from) close()
      held ??= open(source, entry)
      return readUpTo(held, from, Math.min(to, entry.size))
    },
    check: async (signal) => {
      if (!isSound) await readThrough(source, entry, signal)
      isSound = true
    },
    close,
  }
}
