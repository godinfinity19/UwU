'use client'

import { useEffect, useRef, useState, type JSX } from 'react'

import { RevealBlock } from '@/components/motion/Reveal'
import { Card } from '@/components/ui/Card'
import { Field, inputClass } from '@/components/ui/Modal'
import { keepTyped } from '@/lib/keep-typed'
import type { VaultCopy } from '@/lib/platform/vault-copy'

import { orUnanswered } from './platform-requests'
import { ToolAnswer, ToolSubmit } from './platform-tool'
import { issueConsumerAction, issueGrantAction, revokeVaultAction, showVaultAction, type VaultAnswer } from './vault-actions'
import { ConsumerRow } from './vault-consumer'
import { IssueConsumer, NewSecret } from './vault-issue'
import type { StandingView } from './vault-view'

export type VaultWords = Omit<VaultCopy, 'waiting' | 'invalid' | 'failed' | 'noOrg' | 'unread' | 'issued' | 'given' | 'revokedNow' | 'usage'>
export type VaultStart = { readonly standing?: StandingView; readonly credential?: string }
/** Sends one of the card's forms, and takes what came back. */
export type Send = (form: FormData) => Promise<void>

const show = orUnanswered(showVaultAction, 'vault')
const consumer = orUnanswered(issueConsumerAction, 'vault')
const grant = orUnanswered(issueGrantAction, 'vault')
const revoke = orUnanswered((_state: null, input: Parameters<typeof revokeVaultAction>[0]) => revokeVaultAction(input), 'vault')

/**
 * The consumers and grants of one organization, found by its id. What is listed is the server's last answer, read
 * after each write; a new consumer's secret stays on the screen until another organization is asked for.
 */
export function VaultTool({ words, functions, initial = {} }: { words: VaultWords; functions: readonly string[]; initial?: VaultStart }): JSX.Element {
  const [state, setState] = useState<VaultAnswer>(initial)
  const said = useRef<HTMLDivElement>(null)

  // a pressed button stands disabled while it works, which drops focus: the answer takes it
  useEffect(() => {
    if (state.answer && document.activeElement === document.body) said.current?.focus()
  }, [state])

  const take = (next: VaultAnswer | { readonly kind: 'unanswered' }, fresh = false): void =>
    setState((held) => {
      if ('kind' in next) return { ...held, answer: { ok: false, text: words.unanswered } }
      return { answer: next.answer, standing: next.standing ?? (fresh ? undefined : held.standing), credential: next.credential ?? (fresh ? undefined : held.credential) }
    })
  const { standing } = state
  const done = state.answer?.ok

  return (
    <RevealBlock>
      <Card>
        <p className="eyebrow">{words.eyebrow}</p>
        <h2 className="mt-2 text-lead font-semibold text-ink-900">{words.title}</h2>
        <p className="mt-2 max-w-[62ch] text-body leading-relaxed text-ink-600">{words.body}</p>
        <form ref={keepTyped} action={async (form) => take(await show(null, form), true)} className="mt-5 flex flex-wrap items-end gap-3">
          <Field label={words.org} className="min-w-0 flex-1 basis-72">
            <input name="org" required dir="ltr" spellCheck={false} autoComplete="off" className={`${inputClass} w-full font-mono`} />
          </Field>
          <ToolSubmit idle={words.show} busy={words.working} />
        </form>
        <div ref={said} tabIndex={-1} className="focus:outline-none">
          {state.answer ? <ToolAnswer answer={state.answer} /> : null}
        </div>
        {state.credential ? <NewSecret words={words} credential={state.credential} /> : null}
        {standing ? (
          <section className="mt-6">
            <h3 dir="auto" className="align-page break-words text-card font-semibold text-ink-900">{standing.name}</h3>
            <p className="eyebrow mt-4">{words.consumers}</p>
            {standing.consumers.length === 0 ? <p className="mt-2 text-body text-ink-700">{words.nobody}</p> : null}
            <ul className="mt-2">
              {standing.consumers.map((one) => (
                <ConsumerRow
                  key={one.id}
                  words={words}
                  functions={functions}
                  consumer={one}
                  org={standing.org}
                  done={done}
                  onGrant={async (form) => take(await grant(null, form))}
                  onRevoke={async (kind, id) => {
                    const revoked = await revoke(null, { org: standing.org, kind, id })
                    take(revoked)
                    return 'kind' in revoked ? false : revoked.answer?.ok
                  }}
                />
              ))}
            </ul>
            <IssueConsumer words={words} org={standing.org} done={done} onIssue={async (form) => take(await consumer(null, form))} />
          </section>
        ) : null}
      </Card>
    </RevealBlock>
  )
}
