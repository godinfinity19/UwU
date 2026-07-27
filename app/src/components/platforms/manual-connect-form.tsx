'use client'

import { useFormState, useFormStatus } from 'react-dom'
import { KeyRound, Loader2, Unplug } from 'lucide-react'
import type { PlatformMeta, PlatformStatus } from '@/lib/platforms/types'
import { savePlatformKeys, disconnectPlatform } from '@/app/(dashboard)/connections/platform-actions'

function SubmitButton({ children }: { children: React.ReactNode }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-pop inline-flex min-h-11 items-center gap-1.5 px-5 py-2.5 text-sm"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
      حفظ في الخزنة
    </button>
  )
}

function DisconnectButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      onClick={(e) => {
        if (!confirm('فصل المنصة ومسح كل مفاتيحها من الخزنة؟')) e.preventDefault()
      }}
      className="inline-flex min-h-11 items-center gap-1.5 rounded-button border border-danger/40 px-4 py-2 text-sm font-bold text-danger transition-colors hover:bg-danger-fill/10 disabled:opacity-50"
    >
      <Unplug className="h-4 w-4" /> فصل المنصة
    </button>
  )
}

/**
 * Manual connect: one input per credential field from the platform's registry
 * entry (labels/hints follow the platform's own docs). Saved values are never
 * echoed back — a set secret shows as "محفوظ ✓" and an empty submit keeps it.
 */
export function ManualConnectForm({ meta, status }: { meta: PlatformMeta; status: PlatformStatus }) {
  const [saveState, saveAction] = useFormState(savePlatformKeys, null)
  const [discState, discAction] = useFormState(disconnectPlatform, null)
  const anySet = status.setKeys.length > 0

  return (
    // Nested inside the drawer, so it takes the card material without a second
    // glowing ring.
    <div className="card card-static border-border/40 p-5">
      <form action={saveAction} className="space-y-4">
        <input type="hidden" name="platform" value={meta.id} />
        {meta.fields.map((f) => {
          const isSet = status.setKeys.includes(f.vaultKey)
          return (
            <div key={f.vaultKey}>
              <div className="mb-2 flex items-center justify-between gap-2">
                <label htmlFor={`${meta.id}-${f.vaultKey}`} className="text-sm font-medium text-fg">
                  {f.labelAr}
                  {f.required && <span className="text-danger"> *</span>}
                </label>
                {isSet && <span className="shrink-0 text-xs text-success">محفوظ ✓</span>}
              </div>
              <input
                id={`${meta.id}-${f.vaultKey}`}
                name={f.vaultKey}
                type={f.secret ? 'password' : 'text'}
                placeholder={isSet ? '•••• اتركه فارغًا للإبقاء على المحفوظ' : (f.placeholder ?? '')}
                autoComplete="off"
                className="input-base ltr w-full text-sm"
              />
              <p className="mt-2 text-xs leading-relaxed text-muted">{f.hintAr}</p>
            </div>
          )
        })}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <SubmitButton>حفظ</SubmitButton>
          <a
            href={meta.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="text-xs text-brand-dark underline-offset-2 hover:underline"
          >
            وثائق المنصة الرسمية ↗
          </a>
        </div>
        {saveState && (
          <p className={`text-sm ${saveState.ok ? 'text-success' : 'text-danger'}`}>{saveState.message}</p>
        )}
      </form>

      {anySet && (
        <form action={discAction} className="mt-5 border-t border-divider/25 pt-5">
          <input type="hidden" name="platform" value={meta.id} />
          <DisconnectButton />
          {discState && (
            <p className={`mt-2 text-sm ${discState.ok ? 'text-success' : 'text-danger'}`}>{discState.message}</p>
          )}
        </form>
      )}
    </div>
  )
}
