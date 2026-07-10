'use client'

import { useFormState } from 'react-dom'
import { PlugZap, Wand2 } from 'lucide-react'
import { installN8nWorkflows, saveAndTestN8n, testN8n, type ConnState } from './actions'
import { SubmitButton } from '@/components/submit-button'
import { Badge, Card, CardBody, SectionTitle } from '@/components/ui'
import type { N8nConnection, N8nStatus } from '@/types/db'

const STATUS_LABEL: Record<N8nStatus, string> = {
  disconnected: 'غير متصل',
  connected: 'متصل ✅',
  error: 'خطأ في الاتصال',
}
const STATUS_TONE: Record<N8nStatus, 'muted' | 'success' | 'danger'> = {
  disconnected: 'muted',
  connected: 'success',
  error: 'danger',
}

export function N8nConnectForm({ connection }: { connection: N8nConnection | null }) {
  const [saveState, saveAction] = useFormState<ConnState, FormData>(saveAndTestN8n, null)
  const [testState, testAction] = useFormState<ConnState, FormData>(testN8n, null)
  const [installState, installAction] = useFormState<ConnState, FormData>(installN8nWorkflows, null)

  const status = connection?.status ?? 'disconnected'
  const hasKey = Boolean(connection?.api_key_ciphertext)
  const feedback = saveState ?? testState

  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex items-center justify-between">
          <SectionTitle>
            <span className="flex items-center gap-2">
              <PlugZap className="h-5 w-5 text-brand" /> n8n
            </span>
          </SectionTitle>
          <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>
        </div>

        <p className="text-sm text-muted">
          اربط سيرفر n8n الخاص بيك عشان الداشبورد يشغّل خط الإنتاج. محتاج حاجتين بس: رابط n8n +
          مفتاح API. السِر المشترك بيتولّد ويتخزّن مشفّر تلقائيًا.
        </p>

        <div className="rounded-lg border border-border bg-bg/60 p-3 text-xs text-muted">
          🔑 تجيب المفتاح من n8n: <span className="text-fg">Settings → n8n API → Create an API key</span>{' '}
          — وانسخه هنا.
        </div>

        <form action={saveAction} className="space-y-4">
          <div>
            <label className="label-base" htmlFor="base_url">
              رابط n8n
            </label>
            <input
              id="base_url"
              name="base_url"
              type="url"
              dir="ltr"
              required
              defaultValue={connection?.base_url ?? ''}
              placeholder="https://n8n.your-domain.com"
              className="input-base text-left"
            />
          </div>

          <div>
            <label className="label-base" htmlFor="api_key">
              مفتاح n8n API
            </label>
            <input
              id="api_key"
              name="api_key"
              type="password"
              dir="ltr"
              autoComplete="off"
              required={!hasKey}
              placeholder={hasKey ? '•••••••• (محفوظ — اكتب مفتاح جديد للتغيير)' : 'n8n_api_...'}
              className="input-base text-left"
            />
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton>حفظ واختبار</SubmitButton>
            {feedback && (
              <span className={feedback.ok ? 'text-sm text-success' : 'text-sm text-danger'}>
                {feedback.message}
              </span>
            )}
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
          {connection?.last_error && !feedback && (
            <span className="text-sm text-danger">{connection.last_error}</span>
          )}
        </div>
      </CardBody>
    </Card>
  )
}
