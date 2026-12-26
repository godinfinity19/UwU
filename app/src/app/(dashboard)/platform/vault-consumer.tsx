'use client'

import { useState, type JSX } from 'react'

import { Field, inputClass } from '@/components/ui/Modal'
import { SpringSelect } from '@/components/ui/SpringSelect'
import { UndoButton } from '@/components/ui/UndoButton'
import { keepTyped } from '@/lib/keep-typed'

import { ToolSubmit } from './platform-tool'
import type { Send, VaultWords } from './vault-tool'
import type { ConsumerView } from './vault-view'

type Revoke = (kind: 'consumer' | 'grant', id: string) => Promise<boolean | undefined>

/** One consumer, its grants, and the form that gives it another. A revoked one keeps its history and takes no grant. */
export function ConsumerRow({
  words,
  functions,
  consumer,
  org,
  done,
  onGrant,
  onRevoke,
}: {
  words: VaultWords
  functions: readonly string[]
  consumer: ConsumerView
  org: string
  /** Whether the card's last press went through, which empties the form it came from. */
  done?: boolean
  onGrant: Send
  onRevoke: Revoke
}): JSX.Element {
  return (
    <li className="rule-dotted py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h4 dir="auto" className="align-page break-words text-body font-semibold text-ink-900">{consumer.name}</h4>
          <p className="mt-0.5 text-mono-xs text-ink-600">
            {consumer.kind} · <span className="ltr-num break-all font-mono">{consumer.id}</span>
          </p>
        </div>
        {consumer.revoked ? (
          <p className="text-body font-medium text-ink-700">{words.revoked}</p>
        ) : (
          <UndoButton label={words.revoke} doneLabel={words.revoked} icon="trash" tone="danger" context={consumer.name} onCommit={() => onRevoke('consumer', consumer.id)} />
        )}
      </div>
      <p className="eyebrow mt-3">{words.grants}</p>
      {consumer.grants.length === 0 ? <p className="mt-1.5 text-body text-ink-700">{words.noGrants}</p> : null}
      <ul className="mt-2 space-y-2">
        {consumer.grants.map((grant) => (
          <li key={grant.id} className="glass-tile flex flex-wrap items-center justify-between gap-3 rounded-in px-4 py-3">
            <div className="min-w-0">
              <p className="text-mono-xs text-ink-800">
                <span className="ltr-num break-all font-mono">{grant.fn}</span>
              </p>
              <p className="mt-0.5 text-body text-ink-700">{grant.usage}</p>
            </div>
            {grant.state === 'standing' && !consumer.revoked ? (
              <UndoButton label={words.revoke} doneLabel={words.revoked} icon="trash" tone="danger" context={`${consumer.name} ${grant.fn}`} onCommit={() => onRevoke('grant', grant.id)} />
            ) : (
              <p className="text-body font-medium text-ink-700">{grant.state === 'ended' ? words.ended : words.revoked}</p>
            )}
          </li>
        ))}
      </ul>
      {consumer.revoked ? null : <GiveGrant words={words} functions={functions} consumer={consumer} org={org} done={done} onGrant={onGrant} />}
    </li>
  )
}

function GiveGrant({ words, functions, consumer, org, done, onGrant }: { words: VaultWords; functions: readonly string[]; consumer: ConsumerView; org: string; done?: boolean; onGrant: Send }): JSX.Element {
  const [fn, setFn] = useState(functions[0] ?? '')
  return (
    <form ref={keepTyped} data-done={done} action={onGrant} aria-label={`${words.give} ${consumer.name}`} className="mt-3 flex flex-wrap items-end gap-3">
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="consumer" value={consumer.id} />
      <div className="min-w-0 basis-48">
        <p className="mb-1.5 text-sm font-medium text-ink-800">{words.grantFunction}</p>
        <SpringSelect name="fn" value={fn} onChange={setFn} dir="ltr" aria-label={`${words.grantFunction} ${consumer.name}`} options={functions.map((id) => ({ value: id, label: id }))} />
      </div>
      <Field label={words.grantBudget} className="w-40">
        <input name="budget" type="number" required min={1} max={1000000000} defaultValue={100} className={`${inputClass} w-full`} />
      </Field>
      <Field label={words.grantDays} className="w-40">
        <input name="days" type="number" required min={1} max={365} defaultValue={30} className={`${inputClass} w-full`} />
      </Field>
      <ToolSubmit idle={words.give} busy={words.working} />
    </form>
  )
}
