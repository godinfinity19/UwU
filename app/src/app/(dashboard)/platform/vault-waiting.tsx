'use client'

import { useActionState, useEffect, useRef, type JSX } from 'react'

import { RevealBlock } from '@/components/motion/Reveal'
import { Card } from '@/components/ui/Card'
import type { VaultCopy } from '@/lib/platform/vault-copy'

import type { PlatformAnswer } from './actions'
import { orUnanswered, type Unanswered } from './platform-requests'
import { ToolAnswer, ToolSubmit } from './platform-tool'
import { tellCallAction } from './vault-actions'
import type { WaitingView } from './vault-view'
import type { Shown } from './waiting-card'

export type VaultWaitingWords = Pick<VaultCopy['waiting'], 'eyebrow' | 'title' | 'body' | 'none' | 'ran' | 'notRun'> & {
  readonly working: string
  readonly unanswered: string
}

const tell = orUnanswered((_state: null, form: FormData) => tellCallAction(null, form), 'vault')

/** The calls nobody knows the end of, each with the two answers a person can give. */
export function VaultWaiting({ words, calls }: { words: VaultWaitingWords; calls: Shown<WaitingView> }): JSX.Element {
  return (
    <RevealBlock>
      <Card>
        <p className="eyebrow">{words.eyebrow}</p>
        <h2 className="mt-2 text-lead font-semibold text-ink-900">{words.title}</h2>
        <p className="mt-2 max-w-[62ch] text-body leading-relaxed text-ink-600">{words.body}</p>
        {'unread' in calls ? (
          <ToolAnswer answer={{ ok: false, text: calls.unread }} />
        ) : calls.length === 0 ? (
          <p className="mt-4 text-body font-medium text-ink-700">{words.none}</p>
        ) : (
          <ul className="mt-5">
            {calls.map((call) => (
              <Row key={`${call.consumer}/${call.requestId}`} words={words} call={call} />
            ))}
          </ul>
        )}
      </Card>
    </RevealBlock>
  )
}

function Row({ words, call }: { words: VaultWaitingWords; call: WaitingView }): JSX.Element {
  const [state, action] = useActionState<PlatformAnswer | Unanswered | null, FormData>(tell, null)
  const heading = useRef<HTMLHeadingElement>(null)
  const answer: PlatformAnswer | null = state && 'kind' in state ? { ok: false, text: words.unanswered } : state

  useEffect(() => {
    if (state && document.activeElement === document.body) heading.current?.focus()
  }, [state])

  return (
    <li className="rule-dotted py-4 first:pt-0 last:pb-0">
      <h3 ref={heading} tabIndex={-1} dir="auto" className="align-page break-words text-card font-semibold text-ink-900 focus:outline-none">
        {call.organization}
      </h3>
      <p className="mt-1 text-mono-xs text-ink-800">
        <span className="ltr-num break-all font-mono">{call.fn}</span>
      </p>
      <p className="mt-0.5 text-mono-xs text-ink-600">
        <span className="ltr-num break-all font-mono">{call.requestId}</span>
      </p>
      <p className="mt-1.5 text-body text-ink-700">{call.since}</p>
      {answer?.ok ? null : (
        <form action={action} aria-label={`${call.organization} ${call.requestId}`} className="mt-3 flex flex-wrap gap-2">
          <input type="hidden" name="org" value={call.org} />
          <input type="hidden" name="consumer" value={call.consumer} />
          <input type="hidden" name="requestId" value={call.requestId} />
          <ToolSubmit idle={words.ran} busy={words.working} name="ran" value="yes" />
          <ToolSubmit idle={words.notRun} busy={words.working} name="ran" value="no" />
        </form>
      )}
      {answer ? <ToolAnswer answer={answer} /> : null}
    </li>
  )
}
