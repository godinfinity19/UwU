import 'server-only'

import { z } from 'zod'

import { SECRET_KEYS, deleteSecret, getSecret, getSecretWithMeta, setSecret } from '@/lib/secrets'
import { GRAPH, getJson } from './graph'
import type { OAuthTokenResult } from './types'

/**
 * Choosing which Facebook Page this workspace publishes as.
 *
 * ## Why a whole module
 *
 * The exchange used to take `pages.data[0]` — the first Page Graph happened to
 * list, in an order Meta does not promise — and never told anyone. This
 * workspace administers two, so publishing was bound to an arbitrary one and the
 * only honest thing the UI could do was record a count.
 *
 * A picker needs three things the exchange cannot do alone: the person's Pages
 * fetched fresh (a name or an Instagram link can change between sign-in and
 * choice), a place to park the user token in the meantime, and a commit step
 * that derives exactly the secrets the publish path reads. Those three live here.
 *
 * ## The Instagram consequence
 *
 * Under Path A (ADR-030) Instagram publishes with the **Page token** plus the
 * Page's linked IG business id. So this is not only a Facebook choice — picking a
 * Page picks the Instagram account too, and a Page with no professional Instagram
 * on it means Instagram stays unconnected however good the Facebook token is.
 * The picker shows that link explicitly, because "why is Instagram still not
 * connected" is otherwise unanswerable from the screen.
 */

/** Fields the picker needs. `tasks` is what tells us they may actually post. */
export const META_PAGE_FIELDS =
  'id,name,access_token,category,tasks,picture{url},instagram_business_account{id,username,profile_picture_url}'

const igSchema = z.object({
  id: z.string(),
  username: z.string().optional(),
  profile_picture_url: z.string().optional(),
})

const pageSchema = z.object({
  id: z.string(),
  name: z.string().optional(),
  access_token: z.string(),
  category: z.string().optional(),
  tasks: z.array(z.string()).optional(),
  picture: z.object({ data: z.object({ url: z.string() }).partial() }).optional(),
  instagram_business_account: igSchema.optional(),
})

export const metaPagesSchema = z.object({ data: z.array(pageSchema).optional() })

export type MetaPage = z.infer<typeof pageSchema>

/** What the picker screen renders — no token ever crosses to the client. */
export type MetaPageChoice = {
  id: string
  name: string
  category: string | null
  avatarUrl: string | null
  /** Meta says this person may create content on this Page. */
  canPublish: boolean
  instagram: { id: string; username: string | null; avatarUrl: string | null } | null
}

/** Strip a Page down to what the screen may see. Deliberately drops the token. */
export function toChoice(page: MetaPage): MetaPageChoice {
  const ig = page.instagram_business_account
  return {
    id: page.id,
    name: page.name?.trim() || page.id,
    category: page.category ?? null,
    avatarUrl: page.picture?.data?.url ?? null,
    /* `tasks` is absent on some responses; absence is not a refusal, so it is
       read as permitted rather than hiding a Page the person can actually use. */
    canPublish: page.tasks ? page.tasks.includes('CREATE_CONTENT') : true,
    instagram: ig
      ? { id: ig.id, username: ig.username ?? null, avatarUrl: ig.profile_picture_url ?? null }
      : null,
  }
}

/**
 * Every vault secret one chosen Page provisions.
 *
 * Shared by the exchange (when there is exactly one Page and no choice to make)
 * and by the commit below, so the two can never provision different things —
 * which is the bug this whole module exists to remove, one level down.
 */
export function metaPageSecrets(page: MetaPage): NonNullable<OAuthTokenResult['derivedSecrets']> {
  const igId = page.instagram_business_account?.id ?? null
  const secrets: NonNullable<OAuthTokenResult['derivedSecrets']> = [
    { key: SECRET_KEYS.facebookPageId, value: page.id },
    { key: SECRET_KEYS.facebookPageToken, value: page.access_token },
  ]
  if (igId) {
    // IG content publishing uses the PAGE token + the IG business id (Path A).
    secrets.push({ key: SECRET_KEYS.instagramBusinessId, value: igId })
    secrets.push({ key: SECRET_KEYS.instagramAccessToken, value: page.access_token })
  }
  return secrets
}

async function fetchPages(userToken: string): Promise<MetaPage[]> {
  const url = `${GRAPH}/me/accounts?${new URLSearchParams({
    fields: META_PAGE_FIELDS,
    access_token: userToken,
  }).toString()}`
  const res = await getJson(url, metaPagesSchema)
  return res.data ?? []
}

export type PendingSelection =
  | { state: 'none' }
  | { state: 'ready'; pages: MetaPageChoice[] }
  | { state: 'error'; reason: string }

/**
 * The Pages waiting to be chosen from, or why there are none.
 *
 * Read live rather than cached at sign-in: the gap between the two is however
 * long the person takes, and a Page renamed or an Instagram account linked in
 * that window should show the truth, not a snapshot.
 */
export async function listPendingMetaPages(orgId: string): Promise<PendingSelection> {
  const userToken = await getSecret(orgId, SECRET_KEYS.metaPendingUserToken)
  if (!userToken) return { state: 'none' }

  try {
    const pages = await fetchPages(userToken)
    return { state: 'ready', pages: pages.map(toChoice) }
  } catch (e) {
    console.error('[meta-pages] list failed:', e instanceof Error ? e.message : e)
    return {
      state: 'error',
      reason: 'Could not fetch your Facebook Pages. Sign in again and retry.',
    }
  }
}

export type CommitResult = { ok: boolean; message: string }

/**
 * Commit the chosen Page: provision its secrets and retire the pending token.
 *
 * The chosen id is **re-verified against a fresh `/me/accounts`** rather than
 * trusted from the form. A page id is not a secret and the field is user input;
 * looking it up again means the only Pages that can ever be committed are ones
 * this person still administers at this moment.
 */
export async function commitMetaPage(orgId: string, pageId: string): Promise<CommitResult> {
  const pending = await getSecretWithMeta(orgId, SECRET_KEYS.metaPendingUserToken)
  if (!pending) {
    return { ok: false, message: 'Selection session expired. Click "Sign in with Facebook" again.' }
  }
  const userToken = pending.value
  /* Carried forward from the pending row: Meta's data-deletion callback names the
     person by this id and nothing else, so losing it here would make a deletion
     request unanswerable. */
  const metaUserId = typeof pending.meta.metaUserId === 'string' ? pending.meta.metaUserId : null

  let pages: MetaPage[]
  try {
    pages = await fetchPages(userToken)
  } catch (e) {
    console.error('[meta-pages] commit fetch failed:', e instanceof Error ? e.message : e)
    return { ok: false, message: 'Could not verify your Facebook Pages. Please try again.' }
  }

  const page = pages.find((p) => p.id === pageId)
  if (!page) {
    return { ok: false, message: 'This Page is no longer among the Pages you administer.' }
  }

  const connectedAt = new Date().toISOString()
  const igId = page.instagram_business_account?.id ?? null

  // The Page token is the primary Facebook credential; it does not expire while
  // it was derived from a long-lived user token.
  await setSecret(orgId, SECRET_KEYS.facebookPageToken, page.access_token, {
    tokenType: 'page',
    pageId: page.id,
    pageName: page.name ?? null,
    instagramBusinessId: igId,
    accountName: page.name ?? null,
    identity: page.id,
    expiresAt: null,
    refreshToken: null,
    selectedBy: 'owner',
    availablePages: pages.length,
    metaUserId,
    connectedAt,
  })

  for (const derived of metaPageSecrets(page)) {
    if (derived.key === SECRET_KEYS.facebookPageToken) continue // written above, with richer meta
    await setSecret(orgId, derived.key, derived.value, { ...(derived.meta ?? {}), connectedAt })
  }

  /* Retire the user token the moment it has done its one job. It can enumerate
     and act on every Page this person administers, so keeping it "in case" would
     be keeping a wider credential than anything in the product needs. */
  await deleteSecret(orgId, SECRET_KEYS.metaPendingUserToken)

  return {
    ok: true,
    message: igId
      ? `Connected Page "${page.name ?? page.id}" and its linked Instagram account ✅`
      : `Connected Page "${page.name ?? page.id}" ✅ — no professional Instagram account is linked to it yet.`,
  }
}

/** Abandon a pending selection without connecting anything. */
export async function discardPendingMetaSelection(orgId: string): Promise<void> {
  await deleteSecret(orgId, SECRET_KEYS.metaPendingUserToken)
}
