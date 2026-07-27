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
    <form action={formAction} className="space-y-6">
      <FadeIn>
        <Card>
          <CardBody className="space-y-6">
            <SectionTitle>الأتمتة والنشر</SectionTitle>

            <div>
              <label className="label-base" htmlFor="automation_level">
                مستوى الأتمتة
              </label>
              <select
                id="automation_level"
                name="automation_level"
                defaultValue={settings?.automation_level ?? 'manual'}
                className="input-base [&>option]:bg-surface [&>option]:text-fg"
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
                className="input-base text-start"
              />
              <p className="mt-2 text-sm text-muted">عدد المنشورات الأقصى لكل منصة في اليوم الواحد.</p>
            </div>

            <div>
              <span className="label-base">المنصات الافتراضية</span>
              {/* Vision UI chip: a quiet pill on glass that fills with the info
                  blue→cyan gradient once selected (the `.chip[data-selected]`
                  treatment, driven here by the nested checkbox). */}
              <div className="flex flex-wrap gap-3">
                {PLATFORMS.map((platform) => (
                  <label
                    key={platform}
                    className="chip flex min-h-[44px] cursor-pointer items-center gap-2 text-fg has-[:checked]:bg-gradient-info has-[:checked]:border-transparent has-[:checked]:text-white"
                  >
                    <input
                      type="checkbox"
                      name="default_platforms"
                      value={platform}
                      defaultChecked={selectedPlatforms.has(platform)}
                      className="h-4 w-4 accent-white"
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
                className="input-base [&>option]:bg-surface [&>option]:text-fg"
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
          <CardBody className="space-y-6">
            <SectionTitle>الذكاء الاصطناعي</SectionTitle>
            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div>
                <label className="label-base" htmlFor="ai_primary_provider">
                  المزوّد الأساسي
                </label>
                <select
                  id="ai_primary_provider"
                  name="ai_primary_provider"
                  defaultValue={settings?.ai_primary_provider ?? 'nim'}
                  className="input-base [&>option]:bg-surface [&>option]:text-fg"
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
                  className="input-base [&>option]:bg-surface [&>option]:text-fg"
                >
                  {PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {AI_PROVIDER_LABELS[p]}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <p className="text-sm text-muted">
              لو فشل المزوّد الأساسي، بيتحوّل النظام تلقائيًا للمزوّد الاحتياطي.
            </p>
          </CardBody>
        </Card>
      </FadeIn>

      <FadeIn delay={0.16}>
        <Card>
          <CardBody className="space-y-6">
            <SectionTitle>الأمان والحواجز</SectionTitle>
            {/* Nested in a card, so this is the flat #1a1f37 sidenav-button tile
                rather than a second gradient surface. Status still reads through
                the icon and the AA-safe label — never as a large tinted panel. */}
            <label className="flex cursor-pointer items-start gap-3 rounded-xl bg-card2/70 p-4 ring-1 ring-inset ring-border/40 transition-colors hover:ring-brand/60">
              <input
                type="checkbox"
                name="require_publish_confirmation"
                defaultChecked={settings?.require_publish_confirmation ?? true}
                className="mt-1 h-4 w-4 accent-brand-violet"
              />
              <span className="text-sm">
                <span className="flex items-center gap-1.5 text-base font-medium text-success">
                  <ShieldCheck className="h-4 w-4 shrink-0" /> طلب تأكيد قبل أي نشر
                </span>
                <span className="mt-1 block text-sm text-muted">
                  لما يكون مفعّل، أي إجراء نشر (من المساعد أو الأتمتة) بيتحوّل لطلب تأكيد بدل ما يتنفّذ فورًا.
                  يُفضَّل إبقاؤه مفعّلًا.
                </span>
              </span>
            </label>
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
      حفظ الإعدادات
    </button>
  )
}
