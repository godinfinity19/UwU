'use client'

import { useFormState } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, ChevronDown, PlugZap, Wand2 } from 'lucide-react'
import { installN8nWorkflows, saveAndTestN8n, testN8n, type ConnState } from './actions'
import { SubmitButton } from '@/components/submit-button'
import { CardBody, SectionTitle } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { N8nConnection, N8nStatus } from '@/types/db'

/** Status reads as a glowing dot inside a quiet pill — never a colour fill. */
const STATUS: Record<N8nStatus, { label: string; dot: string }> = {
  disconnected: { label: 'غير متصل', dot: 'bg-muted' },
  connected: { label: 'تم الاتصال', dot: 'bg-success-fill' },
  error: { label: 'تحذير — مشكلة في الاتصال', dot: 'bg-warning-fill' },
}

export function N8nConnectForm({ connection }: { connection: N8nConnection | null }) {
  const [saveState, saveAction] = useFormState<ConnState, FormData>(saveAndTestN8n, null)
  const [testState, testAction] = useFormState<ConnState, FormData>(testN8n, null)
  const [installState, installAction] = useFormState<ConnState, FormData>(installN8nWorkflows, null)

  const feedback = saveState ?? testState
  // Reflect the just-run result immediately (before revalidation lands).
  const status: N8nStatus = feedback
    ? feedback.ok
      ? 'connected'
      : 'error'
    : (connection?.status ?? 'disconnected')
  const isConnected = status === 'connected'
  const hasKey = Boolean(connection?.api_key_ciphertext)
  const s = STATUS[status]

  return (
    // The gradient card with its glowing hairline; it's a static panel, not a
    // link, so it doesn't lift. The connection state is carried by the pill.
    <div className="card">
      <CardBody className="space-y-5">
        <div className="flex items-center justify-between">
          <SectionTitle>
            <span className="flex items-center gap-2">
              <PlugZap className="h-5 w-5 text-brand-dark" /> n8n
            </span>
          </SectionTitle>
          <span className="inline-flex items-center gap-2 rounded-pill border border-border/60 bg-white/5 px-3 py-1 text-sm text-fg">
            <span className="relative flex h-2 w-2 shrink-0">
              {isConnected && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success-fill/60" />
              )}
              <span
                aria-hidden
                className={cn('relative inline-flex h-2 w-2 rounded-full ring-2 ring-white/10', s.dot)}
              />
            </span>
            {s.label}
          </span>
        </div>

        <p className="text-base text-muted">
          اربط سيرفر n8n الخاص بيك بحاجتين بس: الرابط + مفتاح API. السِر المشترك بيتولّد ويتخزّن مشفّر
          تلقائيًا.
        </p>

        <form action={saveAction} className="space-y-4">
          <Field
            id="base_url"
            name="base_url"
            label="رابط n8n"
            type="url"
            required
            defaultValue={connection?.base_url ?? ''}
            placeholder="https://n8n.your-domain.com"
            help={
              <ul className="mt-2 list-disc space-y-1 ps-5">
                <li><b>Hostinger:</b> من لوحة الـ VPS، أو الدومين اللي شكله <code className="ltr inline-block rounded-md border border-border/50 bg-card2/80 px-1.5 py-0.5 text-brand-dark">https://n8n.srvXXXX.hstgr.cloud</code></li>
                <li><b>n8n Cloud:</b> رابط الـ workspace بتاعك <code className="ltr inline-block rounded-md border border-border/50 bg-card2/80 px-1.5 py-0.5 text-brand-dark">https://اسمك.app.n8n.cloud</code></li>
                <li><b>Contabo / استضافة ذاتية:</b> الدومين اللي ركّبت عليه n8n (مثلًا <code className="ltr inline-block rounded-md border border-border/50 bg-card2/80 px-1.5 py-0.5 text-brand-dark">https://n8n.دومينك.com</code>)</li>
                <li><b>Railway / Render:</b> الرابط العام اللي بيديهولك المزوّد بعد الـ deploy.</li>
              </ul>
            }
          />

          <Field
            id="api_key"
            name="api_key"
            label="مفتاح n8n API"
            type="password"
            required={!hasKey}
            placeholder={hasKey ? '•••••••• (محفوظ — اكتب مفتاح جديد للتغيير)' : 'n8n_api_...'}
            help={
              <ol className="mt-2 list-decimal space-y-1 ps-5">
                <li>افتح n8n بتاعك.</li>
                <li>تحت على الشمال: <b>Settings (⚙️)</b>.</li>
                <li>اختار <b>n8n API</b> → <b>Create an API key</b>.</li>
                <li>انسخ المفتاح والصقه هنا (بيظهر مرة واحدة بس).</li>
              </ol>
            }
          />

          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton>حفظ واختبار</SubmitButton>
            <AnimatePresence mode="wait">
              {feedback && (
                <motion.span
                  key={feedback.message}
                  initial={{ opacity: 0, x: -8 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0 }}
                  className={cn(
                    'flex items-center gap-1.5 text-sm',
                    feedback.ok ? 'text-success' : 'text-warning',
                  )}
                >
                  {feedback.ok && (
                    <motion.span
                      initial={{ scale: 0, rotate: -30 }}
                      animate={{ scale: 1, rotate: 0 }}
                      transition={{ type: 'spring', stiffness: 500, damping: 14 }}
                    >
                      <CheckCircle2 className="h-4 w-4" />
                    </motion.span>
                  )}
                  {feedback.message}
                </motion.span>
              )}
            </AnimatePresence>
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-3 border-t border-divider/25 pt-5">
          <form action={testAction}>
            <button
              type="submit"
              className="btn-ghost inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm"
            >
              <PlugZap className="h-4 w-4" /> اختبار الاتصال
            </button>
          </form>
          <form action={installAction}>
            {/* Secondary accent: the info blue→cyan gradient. */}
            <button
              type="submit"
              className="btn-info inline-flex min-h-11 items-center gap-2 px-5 py-2.5 text-sm"
            >
              <Wand2 className="h-4 w-4" /> تركيب الـ workflows
            </button>
          </form>
          {installState && <span className="text-sm text-muted">{installState.message}</span>}
        </div>
      </CardBody>
    </div>
  )
}

function Field({
  id,
  name,
  label,
  type,
  required,
  defaultValue,
  placeholder,
  help,
}: {
  id: string
  name: string
  label: string
  type: string
  required?: boolean
  defaultValue?: string
  placeholder?: string
  help: React.ReactNode
}) {
  return (
    <div>
      <label className="label-base" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        name={name}
        type={type}
        dir="ltr"
        required={required}
        autoComplete={type === 'password' ? 'off' : undefined}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="input-base text-start"
      />
      <details className="group mt-2 text-sm text-muted">
        <summary className="flex min-h-11 cursor-pointer list-none items-center gap-1.5 text-brand-dark">
          <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" />
          إزاي أجيبه؟
        </summary>
        <div className="rounded-xl border border-border/60 bg-card2/70 p-4 leading-relaxed">{help}</div>
      </details>
    </div>
  )
}
