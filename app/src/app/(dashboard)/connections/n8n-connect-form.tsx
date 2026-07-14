'use client'

import { useFormState } from 'react-dom'
import { AnimatePresence, motion } from 'framer-motion'
import { CheckCircle2, ChevronDown, PlugZap, Wand2 } from 'lucide-react'
import { installN8nWorkflows, saveAndTestN8n, testN8n, type ConnState } from './actions'
import { SubmitButton } from '@/components/submit-button'
import { CardBody, SectionTitle } from '@/components/ui'
import { cn } from '@/lib/utils'
import type { N8nConnection, N8nStatus } from '@/types/db'

const STATUS: Record<N8nStatus, { label: string; dot: string; chip: string }> = {
  disconnected: { label: 'غير متصل', dot: 'bg-muted', chip: 'bg-muted/10 text-muted' },
  connected: { label: 'تم الاتصال', dot: 'bg-success', chip: 'bg-success/10 text-success' },
  error: { label: 'تحذير — مشكلة في الاتصال', dot: 'bg-warning', chip: 'bg-warning/10 text-warning' },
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
    <motion.div
      className={cn(
        'rounded-card border bg-card shadow-card transition-colors',
        isConnected ? 'border-success/40' : status === 'error' ? 'border-warning/40' : 'border-border',
      )}
      whileHover={
        isConnected
          ? { y: -3, boxShadow: '0 2px 6px rgb(0 0 0 / 0.45), 0 18px 40px -14px rgb(45 212 168 / 0.35)' }
          : undefined
      }
      transition={{ type: 'spring', stiffness: 360, damping: 26 }}
    >
      <CardBody className="space-y-4">
        <div className="flex items-center justify-between">
          <SectionTitle>
            <span className="flex items-center gap-2">
              <PlugZap className="h-5 w-5 text-brand" /> n8n
            </span>
          </SectionTitle>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium',
              s.chip,
            )}
          >
            <span className={cn('relative flex h-2 w-2')}>
              {isConnected && (
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success/60" />
              )}
              <span className={cn('relative inline-flex h-2 w-2 rounded-full', s.dot)} />
            </span>
            {s.label}
          </span>
        </div>

        <p className="text-sm text-muted">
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
                <li><b>Hostinger:</b> من لوحة الـ VPS، أو الدومين اللي شكله <code className="ltr inline-block">https://n8n.srvXXXX.hstgr.cloud</code></li>
                <li><b>n8n Cloud:</b> رابط الـ workspace بتاعك <code className="ltr inline-block">https://اسمك.app.n8n.cloud</code></li>
                <li><b>Contabo / استضافة ذاتية:</b> الدومين اللي ركّبت عليه n8n (مثلًا <code className="ltr inline-block">https://n8n.دومينك.com</code>)</li>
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

        <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <form action={testAction}>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg border border-brand/30 bg-brand-soft px-4 py-2 text-sm font-semibold text-brand transition hover:bg-brand/10"
            >
              <PlugZap className="h-4 w-4" /> اختبار الاتصال
            </button>
          </form>
          <form action={installAction}>
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-semibold text-muted transition hover:text-fg"
            >
              <Wand2 className="h-4 w-4" /> تركيب الـ workflows
            </button>
          </form>
          {installState && <span className="text-sm text-muted">{installState.message}</span>}
        </div>
      </CardBody>
    </motion.div>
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
        className="input-base text-left"
      />
      <details className="group mt-1.5 text-xs text-muted">
        <summary className="flex cursor-pointer list-none items-center gap-1 text-brand">
          <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" />
          إزاي أجيبه؟
        </summary>
        <div className="rounded-lg border border-border bg-bg/50 p-3 leading-relaxed">{help}</div>
      </details>
    </div>
  )
}
