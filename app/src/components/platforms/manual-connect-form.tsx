'use client'

import { useEffect } from 'react'
import { useFormState, useFormStatus } from 'react-dom'
import { KeyRound, Loader2 } from 'lucide-react'
import type { PlatformMeta, PlatformStatus } from '@/lib/platforms/types'
import { savePlatformKeys } from '@/app/(dashboard)/connections/platform-actions'

function SubmitButton() {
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

/**
 * Manual connect: one input per credential field, labels and hints straight from
 * the platform's own docs. Saved values are never echoed back — a stored secret
 * shows as «محفوظ ✓» and an empty submit keeps whatever is there.
 *
 * `onlyKeys` narrows the field list, and it is not a convenience. The registry
 * lists every key a platform owns, and for an OAuth platform most of those are
 * the App REGISTRATION — TikTok's two "fields" are its Client Key and Secret,
 * which connect no account at all. Rendering them behind a door labelled «الربط
 * اليدوي» promises something the platform does not offer. The caller passes the
 * subset that genuinely is a connection (`manualFieldKeys`).
 *
 * The disconnect form that used to live at the bottom is gone. A destructive
 * action sitting under the form you use to SET UP a connection is an invitation
 * to end one by accident; it is one item behind the drawer's gear now, and it
 * only appears once there is something to disconnect.
 */
export function ManualConnectForm({
  meta,
  status,
  onlyKeys,
  onSaved,
}: {
  meta: PlatformMeta
  status: PlatformStatus
  /** Render only these vault keys, in registry order. Omit for all of them. */
  onlyKeys?: string[]
  /** The vault changed — the caller re-reads it so the UI can follow. */
  onSaved?: () => void
}) {
  const [saveState, saveAction] = useFormState(savePlatformKeys, null)
  const fields = onlyKeys ? meta.fields.filter((f) => onlyKeys.includes(f.vaultKey)) : meta.fields

  useEffect(() => {
    if (saveState?.ok) onSaved?.()
  }, [saveState, onSaved])

  return (
    <div className="rounded-card border border-ink-150 bg-white p-5">
      <form action={saveAction} className="space-y-4">
        <input type="hidden" name="platform" value={meta.id} />
        {fields.map((f) => {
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
          <SubmitButton />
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
          <p className={`text-sm ${saveState.ok ? 'text-success' : 'text-danger'}`}>
            {saveState.message}
          </p>
        )}
      </form>
    </div>
  )
}
