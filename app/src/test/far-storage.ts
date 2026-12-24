/**
 * ── A stand-in for Google's storage, where an export's archives lie ──────────
 *
 * A `fetch` that answers ranged requests to signed addresses as an object store does (RFC 9110: 206 with its
 * Content-Range, 416 past the end), from archives built by hand (`zip-builder.ts`). Every request is written down with
 * the bytes it was given, so a test can say what travelled. An answer of another kind is scripted by its address.
 */

import type { ArchiveSource } from '@/lib/archive'

export type FarRequest = { readonly address: string; readonly range: string | null; readonly redirect: RequestRedirect | undefined; readonly isTimed: boolean; readonly given: number }

const RANGE = /^bytes=(\d+)-(\d+)$/

export function farStorage(archives: Readonly<Record<string, ArchiveSource>>) {
  const requests: FarRequest[] = []
  const scripted = new Map<string, () => Response>()

  const answer = async (address: string, range: string | null): Promise<Response> => {
    const other = scripted.get(address)
    if (other) return other()
    const archive = archives[address]
    const asked = RANGE.exec(range ?? '')
    if (!archive || !asked) return new Response(null, { status: archive ? 200 : 403 })
    const first = Number(asked[1])
    const last = Math.min(Number(asked[2]), archive.length - 1)
    if (first > last) return new Response(null, { status: 416 })
    const bytes = await archive.read(first, last - first + 1)
    return new Response(new Uint8Array(bytes), { status: 206, headers: { 'content-range': `bytes ${first}-${last}/${archive.length}`, 'content-length': String(bytes.byteLength) } })
  }

  return {
    requests,
    /** How many bytes left the store in all. */
    given: (): number => requests.reduce((sum, request) => sum + request.given, 0),
    /** An address answers this from now on, whatever it is asked. */
    answers: (address: string, make: () => Response): void => void scripted.set(address, make),
    fetch: async (input: string | URL | Request, init: RequestInit = {}): Promise<Response> => {
      const address = String(input)
      const range = new Headers(init.headers).get('range')
      const res = await answer(address, range)
      requests.push({ address, range, redirect: init.redirect, isTimed: init.signal != null, given: Number(res.headers.get('content-length') ?? 0) })
      return res
    },
  }
}
