'use client'

import { AnimatePresence, motion } from 'framer-motion'
import type { ReactNode } from 'react'
import { useFormState, useFormStatus } from 'react-dom'

import { cn } from '@/lib/cn'
import { T } from '@/lib/motion'
import { Button } from '@/components/ui/Button'
import { Icon } from '@/components/ui/Icon'
import { StatusPill, type Tone } from '@/components/ui/Pill'
import type { N8nConnection, N8nStatus } from '@/types/db'
import { installN8nWorkflows, saveAndTestN8n, testN8n, type ConnState } from './actions'

/**
 * The n8n connect form — two fields and three real server actions.
 *
 * It renders bare (no card of its own): the page owns the surface, so this is a
 * column inside it rather than a second nested panel.
 *
 * Every button here is wired, and every message shown is the one the action
 * returned — including `installN8nWorkflows`, which currently answers "not yet"
 * and says so in its own words instead of being dressed up as a success.
 */

const STATUS: Record<N8nStatus, { label: string; tone: Tone }> = {
  disconnected: { label: 'غير متصل', tone: 'muted' },
  connected: { label: 'تم الاتصال', tone: 'ok' },
  error: { label: 'مشكلة في الاتصال', tone: 'bad' },
}

export function N8nConnectForm({ connection }: { connection: N8nConnection | null }) {
  const [saveState, saveAction] = useFormState<ConnState, FormData>(saveAndTestN8n, null)
  const [testState, testAction] = useFormState<ConnState, FormData>(testN8n, null)
  const [installState, installAction] = useFormState<ConnState, FormData>(installN8nWorkflows, null)

  const feedback = saveState ?? testState
  /* Reflect the just-run result immediately — the row revalidates a beat later,
     and a pill that lags the action it reports is worse than no pill. */
  const status: N8nStatus = feedback
    ? feedback.ok
      ? 'connected'
      : 'error'
    : (connection?.status ?? 'disconnected')
  const hasKey = Boolean(connection?.api_key_ciphertext)
  const s = STATUS[status]

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-body leading-relaxed text-ink-500">
          اربط سيرفر n8n بحاجتين بس: الرابط + مفتاح API. السِر المشترك بيتولّد ويتخزّن مشفّر تلقائيًا.
        </p>
        <StatusPill tone={s.tone}>{s.label}</StatusPill>
      </div>

      <form action={saveAction} className="flex flex-col gap-4">
        <Field
          id="base_url"
          name="base_url"
          label="رابط n8n"
          type="url"
          required
          defaultValue={connection?.base_url ?? ''}
          placeholder="https://n8n.your-domain.com"
          help={
            <ul className="flex list-disc flex-col gap-1 ps-5">
              <li>
                <b className="font-semibold text-ink-700">Hostinger:</b> من لوحة الـ VPS، أو الدومين اللي
                شكله <Code>https://n8n.srvXXXX.hstgr.cloud</Code>
              </li>
              <li>
                <b className="font-semibold text-ink-700">n8n Cloud:</b> رابط الـ workspace بتاعك{' '}
                <Code>https://اسمك.app.n8n.cloud</Code>
              </li>
              <li>
                <b className="font-semibold text-ink-700">Contabo / استضافة ذاتية:</b> الدومين اللي ركّبت
                عليه n8n
              </li>
              <li>
                <b className="font-semibold text-ink-700">Railway / Render:</b> الرابط العام اللي بيديهولك
                المزوّد بعد الـ deploy.
              </li>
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
            <ol className="flex list-decimal flex-col gap-1 ps-5">
              <li>افتح n8n بتاعك.</li>
              <li>
                تحت على الشمال: <b className="font-semibold text-ink-700">Settings</b>.
              </li>
              <li>
                اختار <b className="font-semibold text-ink-700">n8n API</b> →{' '}
                <b className="font-semibold text-ink-700">Create an API key</b>.
              </li>
              <li>انسخ المفتاح والصقه هنا (بيظهر مرة واحدة بس).</li>
            </ol>
          }
        />

        <div className="flex flex-wrap items-center gap-3">
          <SubmitButton variant="solid" icon="save" idle="حفظ واختبار" busy="بنحفظ ونختبر…" />
          <AnimatePresence mode="wait">
            {feedback ? (
              <motion.span
                key={feedback.message}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={T.swap}
                role={feedback.ok ? 'status' : 'alert'}
                className={cn(
                  'flex items-start gap-[6px] text-xs leading-relaxed',
                  feedback.ok ? 'text-success-ink' : 'text-critical-ink',
                )}
              >
                <Icon name={feedback.ok ? 'check-circle' : 'alert'} size={13} className="mt-[2px] shrink-0" />
                {feedback.message}
              </motion.span>
            ) : null}
          </AnimatePresence>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-3 border-t border-ink-150 pt-5">
        <form action={testAction}>
          <SubmitButton variant="outline" icon="refresh" idle="اختبار الاتصال" busy="بنختبر…" />
        </form>
        <form action={installAction}>
          <SubmitButton variant="outline" icon="upload" idle="تركيب الـ workflows" busy="بنركّب…" />
        </form>
        {installState ? (
          <p
            role={installState.ok ? 'status' : 'alert'}
            className={cn(
              'flex-1 basis-full text-xs leading-relaxed',
              installState.ok ? 'text-success-ink' : 'text-warning-ink',
            )}
          >
            {installState.message}
          </p>
        ) : (
          /* Said BEFORE the press, not after. `installN8nWorkflows` has no
             installer behind it yet, and a control whose only honest answer
             arrives once you have already clicked it is a dead button wearing a
             live one's clothes. There is no capability key for this seam — see
             the note in the handover. */
          <p className="flex basis-full items-start gap-2 rounded-in border border-ink-200 bg-ink-50 px-3 py-2 text-xs leading-relaxed text-ink-600">
            <Icon name="info" size={13} className="mt-[2px] shrink-0" />
            تركيب الـworkflows تلقائيًا لسه مش متنفّذ — دلوقتي بتركّبه من n8n نفسه، والزر هيشتغل مع مرحلة
            الـmedia-worker.
          </p>
        )}
      </div>
    </div>
  )
}

/** submit control that reports its own form's pending state */
function SubmitButton({
  variant,
  icon,
  idle,
  busy,
}: {
  variant: 'solid' | 'outline'
  icon: 'save' | 'refresh' | 'upload'
  idle: string
  busy: string
}) {
  const { pending } = useFormStatus()
  return (
    <Button type="submit" variant={variant} icon={icon} disabled={pending}>
      {pending ? busy : idle}
    </Button>
  )
}

/** an inline Latin run inside Arabic prose — isolated, never on a block */
function Code({ children }: { children: ReactNode }) {
  return (
    <code className="ltr rounded-xs border border-ink-150 bg-ink-50 px-[5px] py-px font-mono text-mono-lg text-ink-700">
      {children}
    </code>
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
  help: ReactNode
}) {
  return (
    <div>
      <label className="eyebrow mb-2 block" htmlFor={id}>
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
      {/* A disclosure, not a permanent wall of instructions: the owner needs this
          once per install and never again. */}
      <details className="group mt-2">
        <summary className="flex min-h-[30px] cursor-pointer list-none items-center gap-[6px] text-xs text-brand-600">
          <Icon name="chevron-down" size={12} className="shrink-0 transition-transform group-open:rotate-180" />
          إزاي أجيبه؟
        </summary>
        <div className="mt-2 rounded-in border border-ink-150 bg-ink-50 p-3 text-xs leading-relaxed text-ink-600">
          {help}
        </div>
      </details>
    </div>
  )
}
