import type { JSX } from 'react'

import type { PlatformCopy } from '@/lib/platform/copy'
import { PageHeader } from '@/components/shell/PageHeader'

import { checkHostingProviderAction, rotateEncryptionKeyAction } from './actions'
import type { ErasurePlanView } from './erasure-plan'
import { ErasureTool, type ErasureWords } from './erasure-tool'
import { PlatformTool, type ToolWords } from './platform-tool'

/**
 * The platform page's body, given its words. A server component, so the words
 * reach the browser only inside this page's own answer, for the person who was
 * let in. The design preview renders it on its fixture as well, with a plan of
 * an account's erasure already read (`erasure`).
 */
export function PlatformView({ copy, erasure = null }: { copy: PlatformCopy; erasure?: ErasurePlanView | null }): JSX.Element {
  return (
    <>
      <PageHeader title={copy.title} lede={copy.lede} />
      <PlatformTool words={wordsOf(copy.rotate)} action={rotateEncryptionKeyAction} />
      <PlatformTool words={wordsOf(copy.hosting)} action={checkHostingProviderAction} />
      <ErasureTool words={erasureWords(copy.erasure)} initial={erasure ? { kind: 'plan', view: erasure } : null} />
    </>
  )
}

/** The erasure card's own words; its sentences come with the plan and the answers. */
function erasureWords(tool: PlatformCopy['erasure']): ErasureWords {
  const { eyebrow, title, body, field, submit, working, outsideLead, hold, erasing, unanswered } = tool
  return { eyebrow, title, body, field, submit, working, outsideLead, hold, erasing, unanswered }
}

/** Only what the card shows crosses to the browser; the answers stay with the actions. */
function wordsOf(tool: PlatformCopy['rotate'] | PlatformCopy['hosting']): ToolWords {
  const { eyebrow, title, body, submit, working } = tool
  return { eyebrow, title, body, submit, working }
}
