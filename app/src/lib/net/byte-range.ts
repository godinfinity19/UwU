/** A part of a file, both ends counted. */
export type BytePart = { readonly start: number; readonly end: number }

/**
 * The part of a file of `length` bytes a `Range` header asks for. `whole` when there is no header, when it
 * names several parts, or when it cannot be read: such a header is ignored (RFC 9110, 14.2). Null when the
 * part lies past the file's end, which is answered 416. The clips route cuts a part from a small copy it holds;
 * the address a platform fetches a clip from relays one from the engine's stream (ADR-172).
 */
export function partOf(header: string | null, length: number): BytePart | 'whole' | null {
  const found = /^bytes=(\d{0,15})-(\d{0,15})$/.exec(header?.trim() ?? '')
  const first = found?.[1] ?? ''
  const last = found?.[2] ?? ''
  if (!found || (first === '' && last === '')) return 'whole'
  if (first === '') {
    // the file's last so many bytes
    const count = Number(last)
    return count === 0 || length === 0 ? null : { start: Math.max(0, length - count), end: length - 1 }
  }
  const start = Number(first)
  if (last !== '' && Number(last) < start) return 'whole'
  if (start >= length) return null
  return { start, end: last === '' ? length - 1 : Math.min(Number(last), length - 1) }
}
