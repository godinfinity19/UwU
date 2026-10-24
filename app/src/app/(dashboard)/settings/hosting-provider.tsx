'use client'

import { useActionState, type JSX } from 'react'
import { useFormStatus } from 'react-dom'

import type { ActionState } from '@/lib/action-result'
import { CONTABO_SECRETS } from '@/lib/contabo/secrets'
import { useT } from '@/lib/prefs'
import { Button } from '@/components/ui/Button'
import { RevealBlock } from '@/components/motion/Reveal'
import { Card } from '@/components/ui/Card'

import { checkHostingProviderAction } from './actions'
import { ActionStatus, RunbookCode, RunbookStep } from './runbook'

/**
 * The hosting provider's connection check (ADR-081) — the Contabo groundwork
 * that can be finished before a single server is sold: the account exists, its
 * API credentials are Worker secrets, and the platform can sign in with them.
 *
 * The button only signs in and counts servers. Ordering stays with a flow that
 * has been paid for, and that flow is not built yet. Platform administrators
 * only, like key rotation: the credentials are the company's, not an
 * organization's.
 */
export function HostingProviderCard(): JSX.Element {
  const t = useT()
  const [state, formAction] = useActionState<ActionState, FormData>(checkHostingProviderAction, null)

  return (
    <RevealBlock>
      <Card>
        <p className="eyebrow">{t('set.hosting')}</p>
        <h2 className="mt-2 text-lead font-semibold text-ink-900">{t('set.hosting.title')}</h2>
        <p className="mt-2 max-w-[62ch] text-body leading-relaxed text-ink-600">{t('set.hosting.sub')}</p>

        <ol className="mt-4 flex flex-col gap-3 text-body leading-relaxed text-ink-700">
          <RunbookStep n={1} text={t('set.hosting.step1')} />
          <RunbookStep n={2} text={t('set.hosting.step2')}>
            {CONTABO_SECRETS.map((secret) => (
              <RunbookCode key={secret.name}>
                {secret.name} ← {secret.contaboLabel}
              </RunbookCode>
            ))}
          </RunbookStep>
          <RunbookStep n={3} text={t('set.hosting.step3')} />
        </ol>

        <form action={formAction} className="mt-5">
          <SubmitButton />
        </form>

        <ActionStatus state={state} />
      </Card>
    </RevealBlock>
  )
}

function SubmitButton(): JSX.Element {
  const t = useT()
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant="outline" disabled={pending}>
      {pending ? t('set.hosting.working') : t('set.hosting.submit')}
    </Button>
  )
}
