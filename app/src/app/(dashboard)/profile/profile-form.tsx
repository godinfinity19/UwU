'use client'

import { useFormState, useFormStatus } from 'react-dom'
import { Loader2, Save } from 'lucide-react'
import { saveContentProfile, type FormState } from './actions'
import { Card, CardBody, SectionTitle } from '@/components/ui'
import { FadeIn } from '@/components/motion/primitives'
import { DEVICE_LABELS } from '@/lib/constants'
import type { ContentProfile, Device } from '@/types/db'

const DEVICES: Device[] = ['phone', 'computer', 'both']

export function ProfileForm({ profile }: { profile: ContentProfile | null }) {
  const [state, formAction] = useFormState<FormState, FormData>(saveContentProfile, null)

  return (
    <form action={formAction} className="space-y-6">
      <FadeIn>
        <Card>
          <CardBody className="space-y-6">
            <SectionTitle>الأساسيات</SectionTitle>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <Text name="niche" label="النيتش / المجال" defaultValue={profile?.niche} placeholder="مثال: ريادة أعمال، طبخ، تقنية" />
              <Text name="target_audience" label="الجمهور المستهدف" defaultValue={profile?.target_audience} placeholder="مثال: شباب 18–30 مهتمين بالتقنية" />
              <TextArea name="content_description" label="وصف المحتوى" defaultValue={profile?.content_description} className="md:col-span-2" placeholder="اكتب باختصار المحتوى اللي بتعمله" />
            </div>
          </CardBody>
        </Card>
      </FadeIn>

      <FadeIn delay={0.08}>
        <Card>
          <CardBody className="space-y-6">
            <SectionTitle>الأهداف والموارد</SectionTitle>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <Text name="main_goal" label="الهدف الأساسي" defaultValue={profile?.main_goal} placeholder="مثال: زيادة المتابعين، مبيعات، وعي بالبراند" />
              <Number name="budget_monthly" label="الميزانية الشهرية" defaultValue={profile?.budget_monthly} placeholder="50" hint="بالدولار الأمريكي — يوجّه المساعد لاختيار الأدوات المناسبة." />
              <Select name="device" label="الأجهزة المتاحة" defaultValue={profile?.device ?? ''}>
                <option value="">— اختر —</option>
                {DEVICES.map((d) => (
                  <option key={d} value={d}>
                    {DEVICE_LABELS[d]}
                  </option>
                ))}
              </Select>
              <Text name="posting_frequency" label="معدّل النشر" defaultValue={profile?.posting_frequency} placeholder="مثال: 3 مقاطع يوميًا" />
            </div>
          </CardBody>
        </Card>
      </FadeIn>

      <FadeIn delay={0.16}>
        <Card>
          <CardBody className="space-y-6">
            <SectionTitle>الأسلوب والسياق</SectionTitle>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <Text name="languages" label="اللغات" defaultValue={profile?.languages} placeholder="عربي، إنجليزي" />
              <Text name="tone" label="نبرة المحتوى" defaultValue={profile?.tone} placeholder="مثال: ودّي، احترافي، كوميدي" />
              <TextArea name="current_plan" label="الخطة الحالية" defaultValue={profile?.current_plan} className="md:col-span-2" placeholder="إيه اللي بتعمله دلوقتي؟" />
              <TextArea name="notes" label="ملاحظات إضافية" defaultValue={profile?.notes} className="md:col-span-2" placeholder="أي حاجة تحب المساعد الذكي يعرفها" />
            </div>
          </CardBody>
        </Card>
      </FadeIn>

      <div className="flex flex-wrap items-center gap-4 pt-2">
        <SaveButton />
        {state && (
          <span
            role="status"
            className={`inline-flex items-center gap-2 text-sm ${state.ok ? 'text-success' : 'text-danger'}`}
          >
            <span
              aria-hidden
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${state.ok ? 'bg-success-fill' : 'bg-danger-fill'}`}
            />
            {state.message}
          </span>
        )}
      </div>
    </form>
  )
}

/** Primary action: Vision UI's violet gradient button (radius 12, weight 700,
 *  brightens and glows on hover) with an inline pending spinner. */
function SaveButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="btn-pop inline-flex items-center justify-center gap-2 px-6 py-3 text-base"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
      حفظ الملف
    </button>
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
  hint,
}: {
  name: string
  label: string
  defaultValue?: number | null
  placeholder?: string
  hint?: string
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
        className="input-base text-start"
      />
      {hint && <p className="mt-2 text-sm text-muted">{hint}</p>}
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
      <select
        id={name}
        name={name}
        defaultValue={defaultValue}
        className="input-base [&>option]:bg-surface [&>option]:text-fg"
      >
        {children}
      </select>
    </div>
  )
}
