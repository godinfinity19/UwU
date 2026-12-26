'use client'

import { useState, type JSX } from 'react'

import { Button } from '@/components/ui/Button'
import { Field, inputClass } from '@/components/ui/Modal'
import { SpringSelect } from '@/components/ui/SpringSelect'
import { keepTyped } from '@/lib/keep-typed'

import { ToolSubmit } from './platform-tool'
import type { Send, VaultWords } from './vault-tool'

/** `done`: whether the card's last press went through, which empties the form it came from. */
export function IssueConsumer({ words, org, done, onIssue }: { words: VaultWords; org: string; done?: boolean; onIssue: Send }): JSX.Element {
  const [kind, setKind] = useState<'server' | 'standalone'>('server')
  return (
    <form ref={keepTyped} data-done={done} action={onIssue} aria-label={words.issue} className="mt-6 flex flex-wrap items-end gap-3">
      <input type="hidden" name="org" value={org} />
      <Field label={words.consumerName} className="min-w-0 flex-1 basis-48">
        <input name="name" required maxLength={80} dir="auto" autoComplete="off" className={`${inputClass} w-full`} />
      </Field>
      <div className="basis-48">
        <p className="mb-1.5 text-sm font-medium text-ink-800">{words.consumerKind}</p>
        <SpringSelect
          name="kind"
          value={kind}
          onChange={setKind}
          aria-label={words.consumerKind}
          options={[
            { value: 'server', label: words.kinds.server },
            { value: 'standalone', label: words.kinds.standalone },
          ]}
        />
      </div>
      <ToolSubmit idle={words.issue} busy={words.working} />
    </form>
  )
}

/** The one time a secret is on a screen. */
export function NewSecret({ words, credential }: { words: VaultWords; credential: string }): JSX.Element {
  const [copied, setCopied] = useState<string | null>(null)
  return (
    <div className="note-attention mt-4 rounded-in p-4">
      <Field label={words.secretLabel} hint={words.secretOnce}>
        <input readOnly dir="ltr" value={credential} onFocus={(event) => event.currentTarget.select()} className={`${inputClass} w-full font-mono`} />
      </Field>
      <div className="mt-3">
        <Button type="button" variant="outline" onClick={() => void navigator.clipboard.writeText(credential).then(() => setCopied(credential))}>
          {copied === credential ? words.copied : words.copy}
        </Button>
      </div>
    </div>
  )
}
