'use server'

import { z } from 'zod'

import { issueConsumer, issueGrant, revoke, standingOf, tellCall } from '@/lib/vault-functions/operator'

import type { PlatformAnswer } from './actions'
import { gate } from './gate'
import { standingView, type StandingView } from './vault-view'

/**
 * The Vault cards' actions, each for a platform administrator alone and each asking that itself. A standing that comes
 * back beside the answer is the database's, read after the write, so the card never shows what it only hoped for.
 */

export type VaultAnswer = {
  readonly answer?: PlatformAnswer
  readonly standing?: StandingView
  /** `<consumer id>.<secret>`, in the one answer that carries it */
  readonly credential?: string
}

const Org = z.guid()
const NewConsumer = z.object({ org: Org, name: z.string().trim().min(1).max(80), kind: z.enum(['server', 'standalone']) })
const NewGrant = z.object({
  org: Org,
  consumer: z.guid(),
  fn: z.string().max(200),
  budget: z.coerce.number().int().min(1).max(1_000_000_000),
  days: z.coerce.number().int().min(1).max(365),
})
const Revoked = z.object({ org: Org, kind: z.enum(['consumer', 'grant']), id: z.guid() })
const Told = z.object({ org: Org, consumer: z.guid(), requestId: z.string().min(1).max(200), ran: z.enum(['yes', 'no']) })

const said = (ok: boolean, text: string): VaultAnswer => ({ answer: { ok, text } })

type Gated = Extract<Awaited<ReturnType<typeof gate>>, { admin: string }>

async function withStanding(gated: Gated, org: string, rest: VaultAnswer): Promise<VaultAnswer> {
  const words = gated.copy.vault
  const found = await standingOf(org)
  if (found === null) return { ...rest, answer: rest.answer ?? { ok: false, text: words.unread } }
  if (found === 'unknown-org') return said(false, words.noOrg)
  return { ...rest, standing: standingView(words, gated.locale, found) }
}

export async function showVaultAction(_prev: unknown, form: FormData): Promise<VaultAnswer> {
  const gated = await gate()
  if (gated.refusal) return { answer: gated.refusal }
  const org = Org.safeParse(String(form.get('org') ?? '').trim())
  return org.success ? withStanding(gated, org.data, {}) : said(false, gated.copy.vault.invalid)
}

export async function issueConsumerAction(_prev: unknown, form: FormData): Promise<VaultAnswer> {
  const gated = await gate()
  if (gated.refusal) return { answer: gated.refusal }
  const words = gated.copy.vault
  const sent = NewConsumer.safeParse(Object.fromEntries(form))
  if (!sent.success) return said(false, words.invalid)
  const credential = await issueConsumer({ ...sent.data, by: gated.admin })
  if (credential === null) return said(false, words.failed)
  return withStanding(gated, sent.data.org, { credential, answer: { ok: true, text: words.issued } })
}

export async function issueGrantAction(_prev: unknown, form: FormData): Promise<VaultAnswer> {
  const gated = await gate()
  if (gated.refusal) return { answer: gated.refusal }
  const words = gated.copy.vault
  const sent = NewGrant.safeParse(Object.fromEntries(form))
  if (!sent.success) return said(false, words.invalid)
  const issued = await issueGrant({ ...sent.data, by: gated.admin })
  if (issued !== 'issued') return said(false, issued === null ? words.failed : words.invalid)
  return withStanding(gated, sent.data.org, { answer: { ok: true, text: words.given } })
}

export async function revokeVaultAction(asked: { org: string; kind: 'consumer' | 'grant'; id: string }): Promise<VaultAnswer> {
  const gated = await gate()
  if (gated.refusal) return { answer: gated.refusal }
  const words = gated.copy.vault
  const sent = Revoked.safeParse(asked)
  if (!sent.success) return said(false, words.invalid)
  const done = await revoke(sent.data)
  if (done !== 'revoked') return said(false, done === null ? words.failed : words.invalid)
  return withStanding(gated, sent.data.org, { answer: { ok: true, text: words.revokedNow } })
}

export async function tellCallAction(_prev: unknown, form: FormData): Promise<PlatformAnswer> {
  const gated = await gate()
  if (gated.refusal) return gated.refusal
  const words = gated.copy.vault
  const sent = Told.safeParse(Object.fromEntries(form))
  if (!sent.success) return { ok: false, text: words.invalid }
  const { ran, ...address } = sent.data
  const told = await tellCall(address, ran === 'yes', gated.admin)
  if (told === null) return { ok: false, text: words.failed }
  if (told === 'moved') return { ok: false, text: words.waiting.moved }
  return { ok: true, text: ran === 'yes' ? words.waiting.charged : words.waiting.released }
}
