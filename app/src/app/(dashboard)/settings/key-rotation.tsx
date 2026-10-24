'use client'

import { useActionState, type JSX } from 'react'
import { useFormStatus } from 'react-dom'

import type { ActionState } from '@/lib/action-result'
import { useT } from '@/lib/prefs'
import { Button } from '@/components/ui/Button'
import { RevealBlock } from '@/components/motion/Reveal'
import { Card } from '@/components/ui/Card'

import { rotateEncryptionKeyAction } from './actions'
import { ActionStatus, RunbookCode, RunbookStep } from './runbook'

const ACTIVE_KEY = 'TOKEN_ENCRYPTION_KEY'
const PREVIOUS_KEY = 'TOKEN_ENCRYPTION_KEY_PREVIOUS'
const NEW_KEY_COMMAND = `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`

/**
 * Encryption-key rotation — the one step of the runbook that belongs on a screen.
 *
 * The other steps are secret edits in Cloudflare, which is why the card spells
 * the whole sequence out rather than presenting a lone button: a control that
 * rewrites every secret in the installation should not be reachable by someone
 * who does not know what the step before it was. It is rendered for platform
 * administrators only, and the action refuses everyone else on its own.
 */
export function KeyRotationCard(): JSX.Element {
  const t = useT()
  const [state, formAction] = useActionState<ActionState, FormData>(rotateEncryptionKeyAction, null)

  return (
    <RevealBlock>
      <Card>
        <p className="eyebrow">{t('set.security')}</p>
        <h2 className="mt-2 text-lead font-semibold text-ink-900">{t('set.security.rotation')}</h2>
        <p className="mt-2 max-w-[62ch] text-body leading-relaxed text-ink-600">{t('set.security.rotation.sub')}</p>

        <ol className="mt-4 flex flex-col gap-3 text-body leading-relaxed text-ink-700">
          <RunbookStep n={1} text={t('set.rotate.step1')}>
            <RunbookCode>{NEW_KEY_COMMAND}</RunbookCode>
          </RunbookStep>
          <RunbookStep n={2} text={t('set.rotate.step2')}>
            <RunbookCode>
              {PREVIOUS_KEY} ← {t('set.rotate.current')}
            </RunbookCode>
            <RunbookCode>
              {ACTIVE_KEY} ← {t('set.rotate.new')}
            </RunbookCode>
          </RunbookStep>
          <RunbookStep n={3} text={t('set.rotate.step3')} />
          <RunbookStep n={4} text={t('set.rotate.step4')}>
            <RunbookCode>{PREVIOUS_KEY}</RunbookCode>
          </RunbookStep>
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
      {pending ? t('set.rotate.working') : t('set.rotate.submit')}
    </Button>
  )
}
