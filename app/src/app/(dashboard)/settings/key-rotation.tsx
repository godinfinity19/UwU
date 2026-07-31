'use client'

import { useFormState, useFormStatus } from 'react-dom'

import { Button } from '@/components/ui/Button'
import { rotateEncryptionKeyAction, type FormState } from './actions'

/**
 * Encryption-key rotation — the one step of the runbook that belongs on a screen.
 *
 * The other three are env edits and redeploys, which is why this card spells the
 * whole sequence out rather than presenting a lone button. A control that
 * rewrites every secret in the installation should not be reachable by someone
 * who does not know what the step before it was.
 *
 * It is safe to press twice: rows already sealed by the active key are skipped,
 * so a second run reports "nothing to rotate" instead of doing the work again.
 */
export function KeyRotationCard(): JSX.Element {
  const [state, formAction] = useFormState<FormState, FormData>(rotateEncryptionKeyAction, null)

  return (
    <section className="card mt-6 p-5">
      <p className="eyebrow">أمان</p>
      <h2 className="mt-2 text-lead font-semibold text-fg">تدوير مفتاح التشفير</h2>

      <p className="mt-2 max-w-[62ch] text-sm leading-relaxed text-muted">
        كل الأسرار — توكنات المنصات، مفتاح n8n، مفاتيح الـAPI — مخزّنة مشفّرة بمفتاح رئيسي
        واحد يعيش في إعدادات الخادم. لو تسرّب هذا المفتاح يومًا، هذه هي الطريقة التي
        تُبطِله بها: تضع مفتاحًا جديدًا، ثم تعيد تشفير كل شيء به من هنا.
      </p>

      <ol className="mt-4 space-y-2 text-sm leading-relaxed text-muted-strong">
        <li>
          <span className="text-fg">١.</span> ولّد مفتاحًا جديدًا:{' '}
          <code className="ltr rounded bg-card2 px-1.5 py-0.5 text-mono-xs">
            node -e &quot;console.log(require(&apos;crypto&apos;).randomBytes(32).toString(&apos;base64&apos;))&quot;
          </code>
        </li>
        <li>
          <span className="text-fg">٢.</span> في <code className="ltr text-mono-xs">.env</code> على
          الخادم: انقل القيمة الحالية إلى{' '}
          <code className="ltr text-mono-xs">TOKEN_ENCRYPTION_KEY_PREVIOUS</code>، وضع الجديدة في{' '}
          <code className="ltr text-mono-xs">TOKEN_ENCRYPTION_KEY</code>، ثم أعِد النشر. لا شيء
          يتعطّل — القديم ما زال يفتح ما ختمه.
        </li>
        <li>
          <span className="text-fg">٣.</span> اضغط الزر أدناه.
        </li>
        <li>
          <span className="text-fg">٤.</span> احذف{' '}
          <code className="ltr text-mono-xs">TOKEN_ENCRYPTION_KEY_PREVIOUS</code> وأعِد النشر —
          وقبل هذه الخطوة يظل المفتاح القديم صالحًا.
        </li>
      </ol>

      <form action={formAction} className="mt-5">
        <SubmitButton />
      </form>

      {state && (
        <p
          role="status"
          className={
            state.ok
              ? 'mt-4 rounded-xl border border-success/40 bg-card2/60 px-4 py-3 text-sm leading-relaxed text-success'
              : 'mt-4 rounded-xl border border-danger/40 bg-card2/60 px-4 py-3 text-sm leading-relaxed text-danger'
          }
        >
          {state.message}
        </p>
      )}
    </section>
  )
}

function SubmitButton(): JSX.Element {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant="outline" disabled={pending}>
      {pending ? 'جارٍ إعادة التشفير…' : 'أعِد تشفير كل الأسرار بالمفتاح الحالي'}
    </Button>
  )
}
