import { z } from 'zod'

import { isFailure } from '@/lib/action-result'
import { accountPictureOf } from '@/lib/publishing/accounts'
import { fetchAccountPicture } from '@/lib/publishing/account-picture'

import { session } from '@/app/(dashboard)/engines/access'

/**
 * The picture of a connected account (a YouTube channel's), for a member of the organisation that connected it. The
 * page names an account, never an address: the address kept with the account is read in the person's organisation and
 * the picture is fetched here, so a visitor's browser never talks to the platform and this origin cannot be asked for a
 * picture of anyone's choosing. An account that is not the organisation's, that has no picture, or whose picture is not
 * a small JPEG, PNG or WebP by its own first bytes, has none (`account-picture.ts`).
 */
export const dynamic = 'force-dynamic'

const NO_STORE = 'private, no-store'
/** A channel's picture seldom changes: the browser keeps it a day, for this person alone. */
const KEPT_A_DAY = 'private, max-age=86400'

const accountId = z.guid()

const answer = (status: number): Response => new Response(null, { status, headers: { 'Cache-Control': NO_STORE } })

export async function GET(_request: Request, { params }: { params: Promise<{ account: string }> }): Promise<Response> {
  const { account } = await params

  const s = await session()
  if (isFailure(s)) return answer(s.key === 'err.signIn' ? 401 : 503)

  const id = accountId.safeParse(account)
  if (!id.success) return answer(404)
  const address = await accountPictureOf(s.orgId, id.data)
  if (address === null) return answer(404)
  // a string is never handed to `isFailure`, which reads a member of an object
  if (typeof address !== 'string') return answer(503)

  const picture = await fetchAccountPicture(address)
  if (!picture) return answer(404)

  return new Response(picture.bytes, {
    status: 200,
    headers: {
      'Content-Type': picture.type,
      'Content-Length': String(picture.bytes.byteLength),
      'Cache-Control': KEPT_A_DAY,
      'X-Content-Type-Options': 'nosniff',
    },
  })
}
