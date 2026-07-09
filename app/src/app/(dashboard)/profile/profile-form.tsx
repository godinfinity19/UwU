'use client'

import { useFormState } from 'react-dom'
import { saveContentProfile, type FormState } from './actions'
import { SubmitButton } from '@/components/submit-button'
import { Card, CardBody } from '@/components/ui'
import { DEVICE_LABELS } from '@/lib/constants'
import type { ContentProfile, Device } from '@/types/db'

const DEVICES: Device[] = ['phone', 'computer', 'both']

export function ProfileForm({ profile }: { profile: ContentProfile | null }) {
  const [state, formAction] = useFormState<FormState, FormData>(saveContentProfile, null)

  return (
    <form action={formAction} className="space-y-4">
      <Card>
        <CardBody className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <Text name="niche" label="النيتش / المجال" defaultValue={profile?.niche} placeholder="مثال: ريادة أعمال، طبخ، تقنية" />
          <Text name="target_audience" label="الجمهور المستهدف" defaultValue={profile?.target_audience} placeholder="مثال: شباب 18–30 مهتمين بالتقنية" />
          <TextArea name="content_description" label="وصف المحتوى" defaultValue={profile?.content_description} className="md:col-span-2" placeholder="اكتب باختصار المحتوى اللي بتعمله" />
          <Text name="main_goal" label="الهدف الأساسي" defaultValue={profile?.main_goal} placeholder="مثال: زيادة المتابعين، مبيعات، وعي بالبراند" />
          <Number name="budget_monthly" label="الميزانية الشهرية (دولار)" defaultValue={profile?.budget_monthly} placeholder="50" />
          <Select name="device" label="الأجهزة المتاحة" defaultValue={profile?.device ?? ''}>
            <option value="">— اختر —</option>
            {DEVICES.map((d) => (
              <option key={d} value={d}>
                {DEVICE_LABELS[d]}
              </option>
            ))}
          </Select>
          <Text name="languages" label="اللغات" defaultValue={profile?.languages} placeholder="عربي، إنجليزي" />
          <Text name="tone" label="نبرة المحتوى" defaultValue={profile?.tone} placeholder="مثال: ودّي، احترافي، كوميدي" />
          <Text name="posting_frequency" label="معدّل النشر" defaultValue={profile?.posting_frequency} placeholder="مثال: 3 مقاطع يوميًا" />
          <TextArea name="current_plan" label="الخطة الحالية" defaultValue={profile?.current_plan} className="md:col-span-2" placeholder="إيه اللي بتعمله دلوقتي؟" />
          <TextArea name="notes" label="ملاحظات إضافية" defaultValue={profile?.notes} className="md:col-span-2" placeholder="أي حاجة تحب المساعد الذكي يعرفها" />
        </CardBody>
      </Card>

      <div className="flex items-center gap-3">
        <SubmitButton>حفظ الملف</SubmitButton>
        {state && (
          <span className={state.ok ? 'text-sm text-success' : 'text-sm text-danger'}>
            {state.message}
          </span>
        )}
      </div>
    </form>
  )
}

function Text({
  name,
  label,
  defaultValue,
  placeholder,
}: {
  name: string
  label: string
  defaultValue?: string | null
  placeholder?: string
}) {
  return (
    <div>
      <label className="label-base" htmlFor={name}>
        {label}
      </label>
      <input id={name} name={name} defaultValue={defaultValue ?? ''} placeholder={placeholder} className="input-base" />
    </div>
  )
}

function Number({
  name,
  label,
  defaultValue,
  placeholder,
}: {
  name: string
  label: string
  defaultValue?: number | null
  placeholder?: string
}) {
  return (
    <div>
      <label className="label-base" htmlFor={name}>
        {label}
      </label>
      <input
        id={name}
        name={name}
        type="number"
        min={0}
        step="1"
        dir="ltr"
        defaultValue={defaultValue ?? ''}
        placeholder={placeholder}
        className="input-base text-left"
      />
    </div>
  )
}

function TextArea({
  name,
  label,
  defaultValue,
  placeholder,
  className,
}: {
  name: string
  label: string
  defaultValue?: string | null
  placeholder?: string
  className?: string
}) {
  return (
    <div className={className}>
      <label className="label-base" htmlFor={name}>
        {label}
      </label>
      <textarea
        id={name}
        name={name}
        rows={3}
        defaultValue={defaultValue ?? ''}
        placeholder={placeholder}
        className="input-base resize-y"
      />
    </div>
  )
}

function Select({
  name,
  label,
  defaultValue,
  children,
}: {
  name: string
  label: string
  defaultValue: string
  children: React.ReactNode
}) {
  return (
    <div>
      <label className="label-base" htmlFor={name}>
        {label}
      </label>
      <select id={name} name={name} defaultValue={defaultValue} className="input-base">
        {children}
      </select>
    </div>
  )
}
