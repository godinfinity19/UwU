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
      className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-xs font-semibold text-white transition hover:bg-brand/90 disabled:opacity-50"
    >
      {pending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <KeyRound className="h-3.5 w-3.5" />}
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
      className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-danger transition hover:bg-danger/10 disabled:opacity-50"
    >
      <Unplug className="h-3.5 w-3.5" /> فصل المنصة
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
    <div className="rounded-xl border border-border bg-white/5 p-3">
      <form action={saveAction} className="space-y-2.5">
        <input type="hidden" name="platform" value={meta.id} />
        {meta.fields.map((f) => {
          const isSet = status.setKeys.includes(f.vaultKey)
          return (
            <div key={f.vaultKey}>
              <div className="mb-1 flex items-center justify-between">
                <label htmlFor={`${meta.id}-${f.vaultKey}`} className="text-[11px] font-semibold text-fg">
                  {f.labelAr}
                  {f.required && <span className="text-danger"> *</span>}
                </label>
                {isSet && (
                  <span className="rounded-full bg-success/10 px-2 py-0.5 text-[10px] font-medium text-success">
                    محفوظ ✓
                  </span>
                )}
              </div>
              <input
                id={`${meta.id}-${f.vaultKey}`}
                name={f.vaultKey}
                type={f.secret ? 'password' : 'text'}
                placeholder={isSet ? '•••• اتركه فارغًا للإبقاء على المحفوظ' : (f.placeholder ?? '')}
                autoComplete="off"
                className="input-base ltr w-full text-xs"
              />
              <p className="mt-1 text-[10px] leading-relaxed text-muted">{f.hintAr}</p>
            </div>
          )
        })}
        <div className="flex items-center justify-between pt-1">
          <SubmitButton>حفظ</SubmitButton>
          <a
            href={meta.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="text-[10px] text-muted underline-offset-2 hover:text-brand hover:underline"
          >
            وثائق المنصة الرسمية ↗
          </a>
        </div>
        {saveState && (
          <p className={`text-[11px] font-medium ${saveState.ok ? 'text-success' : 'text-danger'}`}>
            {saveState.message}
          </p>
        )}
      </form>

      {anySet && (
        <form action={discAction} className="mt-2 border-t border-border pt-2">
          <input type="hidden" name="platform" value={meta.id} />
          <DisconnectButton />
          {discState && (
            <p className={`mt-1 text-[11px] ${discState.ok ? 'text-success' : 'text-danger'}`}>
              {discState.message}
            </p>
          )}
        </form>
      )}
    </div>
  )
}
