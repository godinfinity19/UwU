'use client'

import { useActionState, type JSX, type ReactNode } from 'react'
import { useFormStatus } from 'react-dom'

import type { ActionState } from '@/lib/action-result'
import { useT } from '@/lib/prefs'
import { Button } from '@/components/ui/Button'
import { RevealBlock } from '@/components/motion/Reveal'
import { Card } from '@/components/ui/Card'

import { rotateEncryptionKeyAction } from './actions'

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
 *
 * The secret names and the command stay out of the sentences — they are shown
 * as code under the step that uses them, so Arabic text never has to carry an
 * English identifier through its bidi run.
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
          <Step n={1} text={t('set.rotate.step1')}>
            <Code>{NEW_KEY_COMMAND}</Code>
          </Step>
          <Step n={2} text={t('set.rotate.step2')}>
            <Code>
              {PREVIOUS_KEY} ← {t('set.rotate.current')}
            </Code>
            <Code>
              {ACTIVE_KEY} ← {t('set.rotate.new')}
            </Code>
          </Step>
          <Step n={3} text={t('set.rotate.step3')} />
          <Step n={4} text={t('set.rotate.step4')}>
            <Code>{PREVIOUS_KEY}</Code>
          </Step>
        </ol>

        <form action={formAction} className="mt-5">
          <SubmitButton />
        </form>

        {state ? (
          <p
            role="status"
            className={
              state.ok
                ? 'mt-4 rounded-in border border-success-line bg-success-wash/70 px-4 py-3 text-body leading-relaxed text-success-ink'
                : 'mt-4 rounded-in border border-critical-line bg-critical-wash/70 px-4 py-3 text-body leading-relaxed text-critical-ink'
            }
          >
            {t(state.key, state.params)}
          </p>
        ) : null}
      </Card>
    </RevealBlock>
  )
}

function Step({ n, text, children }: { n: number; text: string; children?: ReactNode }): JSX.Element {
  return (
    <li className="flex gap-2">
      <span className="tnum shrink-0 font-semibold text-ink-900">{n}.</span>
      <div className="flex min-w-0 flex-col gap-[6px]">
        <span>{text}</span>
        {children}
      </div>
    </li>
  )
}

/** A command or a secret name: left-to-right inside either language, and wraps instead of overflowing on a phone. */
function Code({ children }: { children: ReactNode }): JSX.Element {
  return (
    <code dir="ltr" className="block self-start break-all rounded-sm bg-ink-50 px-2 py-1 text-start font-mono text-mono-xs text-ink-700">
      {children}
    </code>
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
