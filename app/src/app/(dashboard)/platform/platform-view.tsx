import type { JSX } from 'react'

import type { PlatformCopy } from '@/lib/platform/copy'
import { PageHeader } from '@/components/shell/PageHeader'

import { checkHostingProviderAction, rotateEncryptionKeyAction } from './actions'
import { PlatformTool, type ToolWords } from './platform-tool'

/**
 * The platform page's body, given its words. A server component, so the words
 * reach the browser only inside this page's own answer, for the person who was
 * let in. The design preview renders it on its fixture as well.
 */
export function PlatformView({ copy }: { copy: PlatformCopy }): JSX.Element {
  return (
    <>
      <PageHeader title={copy.title} lede={copy.lede} />
      <PlatformTool words={wordsOf(copy.rotate)} action={rotateEncryptionKeyAction} />
      <PlatformTool words={wordsOf(copy.hosting)} action={checkHostingProviderAction} />
    </>
  )
}

/** Only what the card shows crosses to the browser; the answers stay with the actions. */
function wordsOf(tool: PlatformCopy['rotate'] | PlatformCopy['hosting']): ToolWords {
  const { eyebrow, title, body, submit, working } = tool
  return { eyebrow, title, body, submit, working }
}
