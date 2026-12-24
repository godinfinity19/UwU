import { readCappedText } from './capped-body'

/** What a page asked, its members unread: each server function reads its own (ADR-169). */
export type Asked = Readonly<Record<string, unknown>>

/** What a page's own request sent as JSON, read no further than `maxBytes`: null for anything but an object. */
export async function readAsked(request: Request, maxBytes: number): Promise<Asked | null> {
  const body = await readCappedText(request, maxBytes)
  if (!body.ok) return null
  try {
    const asked: unknown = JSON.parse(body.text)
    return typeof asked === 'object' && asked !== null && !Array.isArray(asked) ? (asked as Asked) : null
  } catch {
    return null
  }
}
