import { createHmac, timingSafeEqual } from 'node:crypto'
import { NextResponse } from 'next/server'

import {
  SECRET_KEYS,
  deleteSecret,
  findOrgsWithSecret,
  getSecret,
  getSecretWithMeta,
} from '@/lib/secrets'
import { appUrl } from '@/lib/urls'

/**
 * Meta's Data Deletion Callback.
 *
 * Meta requires every app requesting advanced permissions to publish a URL it can
 * POST to when somebody removes the app from their Facebook account. The request
 * carries a `signed_request` — `<base64url signature>.<base64url payload>` — whose
 * signature is HMAC-SHA256 over the payload keyed by the **App Secret**, and the
 * payload names the person by their app-scoped `user_id`.
 *
 * The reply must be JSON with a `url` a human can open and a `confirmation_code`.
 *
 * ## What is actually deleted, stated plainly
 *
 * This product stores no Facebook profile. What it holds because of that person's
 * authorization is a set of vault credentials: the Page token, the Page id, and
 * the Instagram business id and token derived from the same Page. Those are what
 * a deletion request is really asking about, and those are what this removes —
 * along with any half-finished sign-in still parked as a pending user token.
 *
 * Clips, posts and captions are the customer's OWN content, created by them and
 * belonging to their workspace. Removing an app authorization is not a request to
 * destroy their work, and treating it as one would be its own kind of data loss.
 * The page at /data-deletion says this in both languages rather than leaving it
 * to be inferred.
 *
 * ## The chicken-and-egg
 *
 * The signature is keyed by an App Secret that lives per-org in the vault, so the
 * org must be known to verify — and the signature is what identifies the org.
 * Candidates are listed and the signature is tested against each; the one that
 * verifies is the app that sent it. With one tenant that is one comparison, and
 * it stays correct as tenants are added.
 */
export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

/** Everything provisioned by a Meta authorization, and nothing else. */
const META_KEYS = [
  SECRET_KEYS.facebookPageToken,
  SECRET_KEYS.facebookPageId,
  SECRET_KEYS.instagramAccessToken,
  SECRET_KEYS.instagramBusinessId,
  SECRET_KEYS.metaPendingUserToken,
] as const

const b64urlToBuffer = (s: string): Buffer => Buffer.from(s, 'base64url')

function equal(a: Buffer, b: Buffer): boolean {
  return a.length === b.length && timingSafeEqual(a, b)
}

type Payload = { user_id?: string; algorithm?: string }

/** Verify + parse, or null. Returns the org whose secret validated the signature. */
async function verify(
  signedRequest: string,
): Promise<{ orgId: string; payload: Payload } | null> {
  const [sigPart, payloadPart] = signedRequest.split('.')
  if (!sigPart || !payloadPart) return null

  let payload: Payload
  try {
    payload = JSON.parse(b64urlToBuffer(payloadPart).toString('utf8')) as Payload
  } catch {
    return null
  }
  // Meta only ever signs these with HMAC-SHA256; anything else is not from Meta.
  if (payload.algorithm && payload.algorithm.toUpperCase() !== 'HMAC-SHA256') return null

  const signature = b64urlToBuffer(sigPart)

  for (const orgId of await findOrgsWithSecret(SECRET_KEYS.metaAppSecret)) {
    const appSecret = await getSecret(orgId, SECRET_KEYS.metaAppSecret)
    if (!appSecret) continue
    const expected = createHmac('sha256', appSecret).update(payloadPart).digest()
    if (equal(signature, expected)) return { orgId, payload }
  }
  return null
}

/** Short, quotable, and derived — no table needed to remember it. */
function confirmationCode(userId: string, orgId: string): string {
  return createHmac('sha256', orgId).update(`${userId}:${Date.now()}`).digest('hex').slice(0, 16)
}

export async function POST(request: Request): Promise<NextResponse> {
  let signedRequest: string | null = null
  try {
    const form = await request.formData()
    const raw = form.get('signed_request')
    signedRequest = typeof raw === 'string' ? raw : null
  } catch {
    signedRequest = null
  }

  if (!signedRequest) {
    return NextResponse.json({ error: 'signed_request missing' }, { status: 400 })
  }

  const verified = await verify(signedRequest)
  if (!verified) {
    // Do not say WHICH check failed: an unsigned caller learns nothing from this.
    return NextResponse.json({ error: 'invalid signed_request' }, { status: 400 })
  }

  const { orgId, payload } = verified
  const userId = payload.user_id ?? ''
  const code = confirmationCode(userId, orgId)

  /* Only delete when this org's connection actually belongs to the person asking.
     A valid signature proves the request came from our app; it does not prove the
     workspace it names is theirs. Where the id was never recorded (a connection
     made before this was captured, or a hand-entered Page token) the credentials
     are removed anyway — an authorization we cannot attribute is one we should
     not keep on a deletion request. */
  const token = await getSecretWithMeta(orgId, SECRET_KEYS.facebookPageToken)
  const recorded = typeof token?.meta.metaUserId === 'string' ? token.meta.metaUserId : null
  const mine = recorded === null || recorded === userId

  let removed = 0
  if (mine) {
    for (const key of META_KEYS) {
      try {
        await deleteSecret(orgId, key)
        removed += 1
      } catch (e) {
        console.error('[data-deletion] delete failed:', key, e instanceof Error ? e.message : e)
      }
    }
  }

  /* The only record this deletion leaves. `console.warn` rather than `info`
     because it must survive a log level that drops chatter — a deletion nobody
     can evidence is a compliance answer we cannot give. A persisted audit row
     needs a migration; tracked in ISSUES.md. */
  console.warn(
    `[data-deletion] meta user ${userId} → org ${orgId}: ${removed} keys removed, code ${code}`,
  )

  return NextResponse.json({
    url: `${appUrl() || 'https://uwumat9.com'}/data-deletion?code=${code}`,
    confirmation_code: code,
  })
}

/** A GET here is a human following the URL — send them to the page that explains it. */
export function GET(): NextResponse {
  return NextResponse.redirect(`${appUrl() || 'https://uwumat9.com'}/data-deletion`)
}
