'use client'

import { useFormState } from 'react-dom'
import { PlugZap } from 'lucide-react'
import { saveN8nConnection, testN8nConnection, type N8nState } from './n8n-actions'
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

export function N8nConnectionForm({ connection }: { connection: N8nConnection | null }) {
  const [saveState, saveAction] = useFormState<N8nState, FormData>(saveN8nConnection, null)
  const [testState, testAction] = useFormState<N8nState, FormData>(testN8nConnection, null)

  const status = connection?.status ?? 'disconnected'
  const hasSecret = Boolean(connection?.secret_ciphertext)

  return (
    <Card>
      <CardBody className="space-y-4">
        <div className="flex items-center justify-between">
          <SectionTitle>
            <span className="flex items-center gap-2">
              <PlugZap className="h-5 w-5 text-brand" /> ربط n8n
            </span>
          </SectionTitle>
          <Badge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</Badge>
        </div>

        <p className="text-sm text-muted">
          اربط سيرفر n8n الخاص بيك عشان الداشبورد يشغّل خط الإنتاج (تنزيل، قص، نشر). السِر
          بيتخزّن مشفّر بالكامل.
        </p>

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
            <label className="label-base" htmlFor="secret">
              السِر المشترك (Shared secret)
            </label>
            <input
              id="secret"
              name="secret"
              type="password"
              dir="ltr"
              autoComplete="off"
              placeholder={hasSecret ? '•••••••• (محفوظ — اكتب سِر جديد للتغيير)' : 'سِر قوي عشوائي'}
              className="input-base text-left"
            />
            <p className="mt-1 text-xs text-muted">
              نفس القيمة اللي هتتحط في n8n كـ header للتحقق من الطلبات.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <SubmitButton>حفظ</SubmitButton>
            {saveState && (
              <span className={saveState.ok ? 'text-sm text-success' : 'text-sm text-danger'}>
                {saveState.message}
              </span>
            )}
          </div>
        </form>

        <form action={testAction} className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
          <button
            type="submit"
            className="inline-flex items-center gap-2 rounded-lg border border-brand/30 bg-brand-soft px-4 py-2 text-sm font-semibold text-brand transition hover:bg-brand/10"
          >
            <PlugZap className="h-4 w-4" /> اختبار الاتصال
          </button>
          {testState && (
            <span className={testState.ok ? 'text-sm text-success' : 'text-sm text-danger'}>
              {testState.message}
            </span>
          )}
          {connection?.last_error && !testState && (
            <span className="text-sm text-danger">{connection.last_error}</span>
          )}
        </form>
      </CardBody>
    </Card>
  )
}
