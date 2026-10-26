/** A message body read as text, or why it was not. */
export type CappedText = { ok: true; text: string } | { ok: false; reason: 'tooLarge' | 'cutOff' }

/**
 * A request's or a response's body as text, read no further than `maxBytes`:
 * refused unread when it declares more, and abandoned the moment it streams
 * past the limit — a missing or false `content-length` must not be what decides.
 */
export async function readCappedText(
  message: { readonly headers: Headers; readonly body: ReadableStream<Uint8Array> | null },
  maxBytes: number,
): Promise<CappedText> {
  const declared = Number(message.headers.get('content-length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) {
    await message.body?.cancel().catch(() => undefined)
    return { ok: false, reason: 'tooLarge' }
  }
  if (!message.body) return { ok: true, text: '' }

  const reader = message.body.getReader()
  const decoder = new TextDecoder()
  let text = ''
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return { ok: true, text: text + decoder.decode() }
      size += value.byteLength
      if (size > maxBytes) {
        await reader.cancel().catch(() => undefined)
        return { ok: false, reason: 'tooLarge' }
      }
      text += decoder.decode(value, { stream: true })
    }
  } catch {
    return { ok: false, reason: 'cutOff' }
  }
}
