'use client'

import { useFormState, useFormStatus } from 'react-dom'
import { Loader2, Save, ShieldCheck } from 'lucide-react'
import { saveSettings, type FormState } from './actions'
import { Card, CardBody, SectionTitle } from '@/components/ui'
import { FadeIn } from '@/components/motion/primitives'
import {
  AI_PROVIDER_LABELS,
  AUTOMATION_LEVEL_LABELS,
  PLATFORM_LABELS,
  PLATFORMS,
  TIMEZONES,
} from '@/lib/constants'
import type { AiProvider, AutomationLevel, Settings } from '@/types/db'

const AUTOMATION_LEVELS: AutomationLevel[] = ['manual', 'review', 'auto']
const PROVIDERS: AiProvider[] = ['nim', 'ollama', 'gemini']

export function SettingsForm({ settings }: { settings: Settings | null }) {
  const [state, formAction] = useFormState<FormState, FormData>(saveSettings, null)
  const selectedPlatforms = new Set(settings?.default_platforms ?? [])

  return (
    <form action={formAction} className="space-y-4">
      <FadeIn>
        <Card>
          <CardBody className="space-y-4">
            <SectionTitle>الأتمتة والنشر</SectionTitle>

            <div>
              <label className="label-base" htmlFor="automation_level">
                مستوى الأتمتة
              </label>
              <select
                id="automation_level"
                name="automation_level"
                defaultValue={settings?.automation_level ?? 'manual'}
                className="input-base"
              >
                {AUTOMATION_LEVELS.map((level) => (
                  <option key={level} value={level}>
                    {AUTOMATION_LEVEL_LABELS[level]}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="label-base" htmlFor="daily_post_limit">
                الحد الأقصى للنشر اليومي
              </label>
              <input
                id="daily_post_limit"
                name="daily_post_limit"
                type="number"
                min={0}
                max={100}
                dir="ltr"
                defaultValue={settings?.daily_post_limit ?? 5}
                className="input-base text-left"
              />
              <p className="mt-1.5 text-xs text-muted">عدد المنشورات الأقصى لكل منصة في اليوم الواحد.</p>
            </div>

            <div>
              <span className="label-base">المنصات الافتراضية</span>
              <div className="flex flex-wrap gap-3">
                {PLATFORMS.map((platform) => (
                  <label
                    key={platform}
                    className="flex cursor-pointer items-center gap-2 rounded-lg border border-border input-glass px-3 py-2 text-sm text-fg transition hover:border-brand/40 hover:bg-white/5 has-[:checked]:border-brand/60 has-[:checked]:bg-brand-soft has-[:checked]:text-fg"
                  >
                    <input
                      type="checkbox"
                      name="default_platforms"
                      value={platform}
                      defaultChecked={selectedPlatforms.has(platform)}
                      className="h-4 w-4 accent-brand"
                    />
                    {PLATFORM_LABELS[platform]}
                  </label>
                ))}
              </div>
            </div>

            <div>
              <label className="label-base" htmlFor="timezone">
                المنطقة الزمنية
              </label>
              <select
                id="timezone"
                name="timezone"
                defaultValue={settings?.timezone ?? 'Africa/Cairo'}
                className="input-base"
              >
                {TIMEZONES.map((tz) => (
                  <option key={tz} value={tz}>
                    {tz}
                  </option>
                ))}
              </select>
            </div>
          </CardBody>
        </Card>
      </FadeIn>

      <FadeIn delay={0.08}>
        <Card>
          <CardBody className="space-y-4">
            <SectionTitle>الذكاء الاصطناعي</SectionTitle>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className="label-base" htmlFor="ai_primary_provider">
                  المزوّد الأساسي
                </label>
                <select
                  id="ai_primary_provider"
                  name="ai_primary_provider"
                  defaultValue={settings?.ai_primary_provider ?? 'nim'}
                  className="input-base"
                >
                  {PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {AI_PROVIDER_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="label-base" htmlFor="ai_fallback_provider">
                  المزوّد الاحتياطي
                </label>
                <select
                  id="ai_fallback_provider"
                  name="ai_fallback_provider"
                  defaultValue={settings?.ai_fallback_provider ?? 'gemini'}
                  className="input-base"
                >
                  {PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {AI_PROVIDER_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-xs text-muted">
              لو فشل المزوّد الأساسي، بيتحوّل النظام تلقائيًا للمزوّد الاحتياطي.
            </p>
          </CardBody>
        </Card>
      </FadeIn>

      <FadeIn delay={0.16}>
        <Card>
          <CardBody className="space-y-3">
            <SectionTitle>الأمان والحواجز</SectionTitle>
            <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-success/30 bg-success/5 p-3 transition hover:border-success/50">
              <input
                type="checkbox"
                name="require_publish_confirmation"
                defaultChecked={settings?.require_publish_confirmation ?? true}
                className="mt-0.5 h-4 w-4 accent-success"
              />
              <span className="text-sm">
                <span className="flex items-center gap-1.5 font-semibold text-success">
                  <ShieldCheck className="h-4 w-4" /> طلب تأكيد قبل أي نشر
                </span>
                <span className="mt-0.5 block text-muted">
                  لما يكون مفعّل، أي إجراء نشر (من المساعد أو الأتمتة) بيتحوّل لطلب تأكيد بدل ما يتنفّذ فورًا.
                  يُفضَّل إبقاؤه مفعّلًا.
                </span>
              </span>
            </label>
          </CardBody>
        </Card>
      </FadeIn>

      <div className="flex flex-wrap items-center gap-3">
        <SaveButton />
        {state && (
          <span className={state.ok ? 'text-sm font-medium text-success' : 'text-sm font-medium text-danger'}>
            {state.message}
          </span>
        )}
      </div>
    </form>
  )
}

/** Gradient primary action with an inline pending spinner (matches the Overview CTA). */
function SaveButton() {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className="gradient-brand inline-flex items-center justify-center gap-2 rounded-xl px-5 py-2.5 text-sm font-semibold text-white shadow-glow transition-transform hover:-translate-y-0.5 disabled:translate-y-0 disabled:opacity-60"
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
      حفظ الإعدادات
    </button>
  )
}
