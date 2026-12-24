/** A part of a file, both ends counted. */
export type BytePart = { readonly start: number; readonly end: number }

/**
 * The part of a file of `length` bytes a `Range` header asks for. `whole` when there is no header, when it
 * names several parts, or when it cannot be read: such a header is ignored (RFC 9110, 14.2). Null when the
 * part lies past the file's end, which is answered 416. The clips route and the address a platform fetches a clip
 * from (ADR-172) both relay the part from the engine's stream, since the engine's door hands out whole files only.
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

/**
 * A part of a file, relayed from the file's whole stream as it is read: what stands before the part is read and passed
 * over, and the source is let go of once the part has left. It breaks when the source ends first.
 */
export function partOfStream(source: ReadableStream<Uint8Array>, { start, end }: BytePart): ReadableStream<Uint8Array> {
  const reader = source.getReader()
  let read = 0
  return new ReadableStream<Uint8Array>(
    {
      async pull(controller) {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) return controller.error(new Error(`The file ended at byte ${read}, before byte ${end}.`))
          const from = read
          read += value.byteLength
          if (read <= start) continue
          controller.enqueue(value.subarray(Math.max(0, start - from), Math.min(value.byteLength, end + 1 - from)))
          if (read <= end) return
          controller.close()
          await reader.cancel().catch(() => undefined)
          return
        }
      },
      cancel: (reason) => reader.cancel(reason),
    },
    { highWaterMark: 0 },
  )
}
