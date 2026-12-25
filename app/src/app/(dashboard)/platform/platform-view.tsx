import type { JSX } from 'react'

import type { PlatformCopy } from '@/lib/platform/copy'
import { PageHeader } from '@/components/shell/PageHeader'

import { checkHostingProviderAction, rotateEncryptionKeyAction } from './actions'
import type { ErasurePlanView } from './erasure-plan'
import { ErasureTool, type ErasureWords } from './erasure-tool'
import { HandoverTool, type HandoverWords } from './handover/handover-tool'
import { PlatformTool, type ToolWords } from './platform-tool'
import { ReviewTool, type ReviewWords } from './review-tool'
import type { ReviewView } from './review-view'
import { StopTool, type StopWords } from './stop-tool'
import type { StopView } from './stop-view'
import type { Shown } from './waiting-card'
import { VaultTool, type VaultStart, type VaultWords } from './vault-tool'
import type { WaitingView } from './vault-view'
import { VaultWaiting, type VaultWaitingWords } from './vault-waiting'

export type VaultShown = { readonly waiting: Shown<WaitingView>; readonly functions: readonly string[]; readonly start?: VaultStart }

/**
 * The platform page's body, given its words. A server component, so the words
 * reach the browser only inside this page's own answer, for the person who was
 * let in. The servers that wait stand first, since they wait for the reader;
 * while none is handed over at all (`null`) their cards are not there. The design preview
 * renders it on its fixture as well, with a plan of an account's erasure
 * already read (`erasure`).
 */
export function PlatformView({
  copy,
  reviews = null,
  stops = null,
  erasure = null,
  vault = null,
}: {
  copy: PlatformCopy
  reviews?: Shown<ReviewView> | null
  stops?: Shown<StopView> | null
  erasure?: ErasurePlanView | null
  /** `null` while the Vault door is shut */
  vault?: VaultShown | null
}): JSX.Element {
  return (
    <>
      <PageHeader title={copy.title} lede={copy.lede} />
      {reviews ? <ReviewTool words={reviewWords(copy.review)} reviews={reviews} /> : null}
      {stops ? <StopTool words={stopWords(copy.stops)} stops={stops} /> : null}
      {vault ? <VaultWaiting words={waitingWords(copy.vault)} calls={vault.waiting} /> : null}
      <HandoverTool words={handoverWords(copy.handover)} />
      <PlatformTool words={wordsOf(copy.rotate)} action={rotateEncryptionKeyAction} />
      <PlatformTool words={wordsOf(copy.hosting)} action={checkHostingProviderAction} />
      {vault ? <VaultTool words={vaultWords(copy.vault)} functions={vault.functions} initial={vault.start} /> : null}
      <ErasureTool words={erasureWords(copy.erasure)} initial={erasure ? { kind: 'plan', view: erasure } : null} />
    </>
  )
}

/** The hand-over card's own words; its sentences come with the answers. */
function handoverWords(tool: PlatformCopy['handover']): HandoverWords {
  const { eyebrow, title, body, hold, working, unanswered } = tool
  return { eyebrow, title, body, hold, working, unanswered }
}

/** The erasure card's own words; its sentences come with the plan and the answers. */
function erasureWords(tool: PlatformCopy['erasure']): ErasureWords {
  const { eyebrow, title, body, field, submit, working, outsideLead, hold, erasing, unanswered } = tool
  return { eyebrow, title, body, field, submit, working, outsideLead, hold, erasing, unanswered }
}

/** The review card's own words; each handover arrives already in its sentences. */
function reviewWords(tool: PlatformCopy['review']): ReviewWords {
  const { eyebrow, title, body, lead, submit, working, none, unanswered } = tool
  return { eyebrow, title, body, lead, submit, working, none, unanswered }
}

/** The stopped servers' own words; what stopped each arrives with it. */
function stopWords(tool: PlatformCopy['stops']): StopWords {
  const { eyebrow, title, body, working, none, goOn, taken, notTaken, unanswered } = tool
  return { eyebrow, title, body, working, none, goOn, taken, notTaken, unanswered }
}

/** Only what the card shows crosses to the browser; the answers stay with the actions. */
function wordsOf(tool: PlatformCopy['rotate'] | PlatformCopy['hosting']): ToolWords {
  const { eyebrow, title, body, submit, working } = tool
  return { eyebrow, title, body, submit, working }
}

function waitingWords(tool: PlatformCopy['vault']): VaultWaitingWords {
  const { eyebrow, title, body, none, ran, notRun } = tool.waiting
  return { eyebrow, title, body, none, ran, notRun, working: tool.working, unanswered: tool.unanswered }
}

/** The consumers' card has no use for the sentences its actions answer with. */
function vaultWords(tool: PlatformCopy['vault']): VaultWords {
  const { waiting: _waiting, invalid: _invalid, failed: _failed, noOrg: _noOrg, unread: _unread, issued: _issued, given: _given, revokedNow: _revokedNow, usage: _usage, ...words } = tool
  return words
}
