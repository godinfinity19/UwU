/**
 * ── The archive reader: what a zip holds, read from where it lies ────────────
 *
 * For the archives Google makes of a person's videos (Takeout, Data Portability): tens of gigabytes that never travel
 * whole. It is handed a way to read bytes and reads only the archive's list, in a browser and in a Worker alike.
 * `listArchive` says what the archive holds, and `openEntry` gives one
 * of its files as a stream of the file's own bytes, unpacked and checked against the list. An archive is an untrusted file: whatever it says is checked, and what
 * is refused is refused with one word a page can turn into a sentence (`ArchiveProblem`).
 *
 * Not here yet: nothing in the product calls it, it does not tell a video from another file or match one with a
 * channel, and a split archive is only recognised, never put together.
 */

export { ArchiveError, type ArchiveProblem } from './error'
export { listArchive, type ArchiveEntry, type ArchiveListing } from './list'
export { openEntry } from './open'
export type { ArchiveSource } from './source'
