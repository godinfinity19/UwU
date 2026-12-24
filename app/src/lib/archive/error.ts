/**
 * Why an archive, or one file of it, is refused. Each is one thing a person can be told.
 *
 * Of an archive, as it is listed:
 * - `not-an-archive`: the file is not a zip.
 * - `incomplete`: it begins as a zip and does not end as one, as a download that was cut short.
 * - `part-of-several`: one part of a split archive, which holds no whole list of its own.
 * - `list-too-long`: more entries, or a longer list, than is read here.
 * - `false-list`: the list says what cannot be true of these bytes.
 * - `overlapping-entries`: two entries share the same bytes, as in an archive made to grow without end.
 * - `unsafe-name`: a name that leads out of its folder, or is not plain text.
 * - `unsupported`: a file under a password, or packed another way than stored or deflated.
 *
 * Of a file, as it is read out:
 * - `larger-than-listed`, `smaller-than-listed`, `wrong-checksum`: its bytes are not the ones the list promised.
 * - `damaged-data`: its packed bytes cannot be unpacked.
 *
 * Of either:
 * - `unreadable`: the bytes could not be read from where the archive lies. The one that may pass on another try.
 */
export type ArchiveProblem =
  | 'not-an-archive'
  | 'incomplete'
  | 'part-of-several'
  | 'list-too-long'
  | 'false-list'
  | 'overlapping-entries'
  | 'unsafe-name'
  | 'unsupported'
  | 'larger-than-listed'
  | 'smaller-than-listed'
  | 'wrong-checksum'
  | 'damaged-data'
  | 'unreadable'

/**
 * An archive refused, or a file that turned out not to be what its archive said. `message` is for the log and holds
 * nothing of the archive's own words and nothing of where it was read from: a name in it is a customer's, and a failed
 * read (kept in `cause`) may carry a signed address.
 */
export class ArchiveError extends Error {
  constructor(
    readonly problem: ArchiveProblem,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options)
    this.name = 'ArchiveError'
  }
}
