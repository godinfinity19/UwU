'use client'

import { useMemo, useRef, useState } from 'react'
import { useFormState, useFormStatus } from 'react-dom'

import { cn } from '@/lib/cn'
import { DEVICE_LABELS } from '@/lib/constants'
import { money } from '@/lib/format'
import { usePrefs } from '@/lib/prefs'
import type { ContentProfile, Device } from '@/types/db'
import { Callout } from '@/components/ui/Callout'
import { areaClass, fieldClass, FormPage, FormRow, FormSection, SaveBar, useDraft } from '@/components/ui/Form'
import { Icon } from '@/components/ui/Icon'
import { saveContentProfile, type FormState } from './actions'

/**
 * The content profile — what the model is *meant* to be told before it is asked
 * anything.
 *
 * This page has an unusual problem: every field is invisible in its effect. The
 * owner cannot tell from a text box whether "tone" rewrites every caption for
 * the next six months. In this codebase it does not yet — nothing reads
 * `content_profile` except this form and the dashboard snapshot — so the page
 * says exactly that instead of implying a pipeline that is not there.
 *
 * **The draft keys ARE the column names.** The zod schema in `./actions.ts`
 * parses `FormData` by name, so a renamed input stops saving without failing;
 * binding the state key, the `name` and the `id` to one string is what makes
 * that rename impossible to do by accident.
 */

const DEVICES: Device[] = ['phone', 'computer', 'both']

type ProfileDraft = {
  niche: string
  content_description: string
  main_goal: string
  target_audience: string
  /** kept as text: an empty box must save as NULL, and `0` is a real budget */
  budget_monthly: string
  device: '' | Device
  current_plan: string
  languages: string
  tone: string
  posting_frequency: string
  notes: string
}

export function ProfileForm({ profile }: { profile: ContentProfile | null }): JSX.Element {
  const [state, formAction] = useFormState<FormState, FormData>(saveContentProfile, null)
  const { currency, fx, locale } = usePrefs()
  const formRef = useRef<HTMLFormElement>(null)

  /* A successful save revalidates `/profile`, so this baseline arrives updated
     and the save bar retires itself. Nothing here invents a success string. */
  const baseline = useMemo<ProfileDraft>(
    () => ({
      niche: profile?.niche ?? '',
      content_description: profile?.content_description ?? '',
      main_goal: profile?.main_goal ?? '',
      target_audience: profile?.target_audience ?? '',
      budget_monthly: profile?.budget_monthly == null ? '' : String(profile.budget_monthly),
      device: profile?.device ?? '',
      current_plan: profile?.current_plan ?? '',
      languages: profile?.languages ?? '',
      tone: profile?.tone ?? '',
      posting_frequency: profile?.posting_frequency ?? '',
      notes: profile?.notes ?? '',
    }),
    [profile],
  )

  const { draft, set, setDraft, changed, dirty, reset } = useDraft(baseline)
  useStoredValues(baseline, setDraft)
  const budgetUsd = Number(draft.budget_monthly)

  return (
    <form ref={formRef} action={formAction}>
      <Callout icon="alert" tone="warn" title="ده بيتحفظ — لكن لسه محدش بيقراه">
        كل حقل هنا بيتحفظ في قاعدة البيانات وبيرجع هنا زي ما هو بالحرف، لكن مفيش لسه كود بيحطّه في برومبت الذكاء
        الاصطناعي — لا في اختيار اللحظات ولا في كتابة الكابشن. سياسة الكابشن الحالية متكتوبة جوه الـworkflow نفسه، مش
        متاخدة من الصفحة دي.
      </Callout>

      <FormPage className="pt-5">
        <FormSection title="المجال والوصف" hint="أول حاجة أي نموذج المفروض يقراها. الوصف الدقيق بيقلّل اللحظات الغلط.">
          <FormRow label="المجال" htmlFor="niche" hint="جملة قصيرة — مثال: ريادة أعمال، طبخ، تقنية.">
            <input
              id="niche"
              name="niche"
              value={draft.niche}
              onChange={(e) => set('niche', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
          <FormRow
            label="وصف المحتوى"
            htmlFor="content_description"
            hint="فقرة. اكتب اللي بتعمله فعلًا، مش اللي نفسك تعمله."
          >
            <textarea
              id="content_description"
              name="content_description"
              rows={4}
              value={draft.content_description}
              onChange={(e) => set('content_description', e.target.value)}
              className={areaClass}
            />
          </FormRow>
        </FormSection>

        <FormSection title="الهدف والجمهور" hint="المفروض توجّه ترتيب اللحظات: اللي يخدم الهدف ياخد درجة أعلى.">
          <FormRow label="الهدف الأساسي" htmlFor="main_goal" hint="مثال: زيادة المتابعين، مبيعات، وعي بالبراند.">
            <input
              id="main_goal"
              name="main_goal"
              value={draft.main_goal}
              onChange={(e) => set('main_goal', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
          <FormRow
            label="الجمهور المستهدف"
            htmlFor="target_audience"
            hint="السن والمكان والمرحلة — كلهم بيأثروا على اللهجة."
          >
            <input
              id="target_audience"
              name="target_audience"
              value={draft.target_audience}
              onChange={(e) => set('target_audience', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
          {/* Free text, not a chip group: the column stores one string and the
              dashboard splits it on commas. A closed vocabulary of chips would
              rewrite a stored «عربي» as «العربية» the first time it saved. */}
          <FormRow
            label="اللغات"
            htmlFor="languages"
            hint="مفصولة بفاصلة — مثال: عربي، إنجليزي. ده مش بيغيّر لغة الواجهة."
          >
            <input
              id="languages"
              name="languages"
              value={draft.languages}
              onChange={(e) => set('languages', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
        </FormSection>

        <FormSection
          title="النبرة والحدود"
          hint="أهم قسم في الصفحة — لما يتوصّل بالبرومبت، النبرة هتتطبّق على كل كابشن."
        >
          <FormRow label="نبرة المحتوى" htmlFor="tone" hint="مثال: ودّي، احترافي، هادي.">
            <input
              id="tone"
              name="tone"
              value={draft.tone}
              onChange={(e) => set('tone', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
          <FormRow
            label="ملاحظات وممنوعات"
            htmlFor="notes"
            hint="اكتبها كما تحب إن النموذج يقراها — النص بيتحفظ بالحرف بدون إعادة صياغة."
          >
            <textarea
              id="notes"
              name="notes"
              rows={4}
              value={draft.notes}
              onChange={(e) => set('notes', e.target.value)}
              className={areaClass}
            />
          </FormRow>
          <p className="flex items-start gap-2 rounded-in border border-warning-line bg-warning-wash/60 px-3 py-2 text-xs leading-relaxed text-warning-ink">
            <Icon name="shield" size={13} className="mt-[2px] shrink-0" />
            <span>
              الممنوعات المطبّقة حاليًا مكتوبة جوه برومبت الـworkflow، ومفيش فلتر بيراجع ناتج النموذج بعدها —
              <strong className="font-semibold"> مراجعتك البشرية في خط الإنتاج هي خط الدفاع الفعلي</strong>، مش النص ده.
            </span>
          </p>
        </FormSection>

        <FormSection title="الإنتاج" hint="الوتيرة والميزانية والجهاز — سياق الأدوات والخطة.">
          {/* Free text, not a number: the column is text and the dashboard reads
              the first integer out of it. A number input would throw the words
              away — «٣ مقاطع يوميًا» would come back as «3». */}
          <FormRow label="معدّل النشر" htmlFor="posting_frequency" hint="نص حر — مثال: ٣ مقاطع في الأسبوع.">
            <input
              id="posting_frequency"
              name="posting_frequency"
              value={draft.posting_frequency}
              onChange={(e) => set('posting_frequency', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
          <FormRow
            label="الميزانية الشهرية"
            htmlFor="budget_monthly"
            hint={
              draft.budget_monthly.trim() === '' || !Number.isFinite(budgetUsd)
                ? 'بالدولار الأمريكي. سيبها فاضية لو مش محدّدة.'
                : `المعروض دلوقتي ${money(fx(budgetUsd), currency, locale)}`
            }
          >
            <input
              id="budget_monthly"
              name="budget_monthly"
              type="number"
              min={0}
              step="1"
              value={draft.budget_monthly}
              onChange={(e) => set('budget_monthly', e.target.value)}
              className={`${fieldClass} ltr-num max-w-[160px]`}
            />
          </FormRow>
          <FormRow label="الأجهزة المتاحة" htmlFor="device">
            <select
              id="device"
              name="device"
              value={draft.device}
              onChange={(e) => set('device', e.target.value as '' | Device)}
              className={`${fieldClass} max-w-[220px]`}
            >
              <option value="">— اختر —</option>
              {DEVICES.map((d) => (
                <option key={d} value={d}>
                  {DEVICE_LABELS[d]}
                </option>
              ))}
            </select>
          </FormRow>
          <FormRow label="الخطة الحالية" htmlFor="current_plan" hint="إيه اللي بتعمله دلوقتي؟">
            <input
              id="current_plan"
              name="current_plan"
              value={draft.current_plan}
              onChange={(e) => set('current_plan', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
        </FormSection>

        <ActionResult state={state} />
      </FormPage>

      <StickySave dirty={dirty} count={changed.length} onReset={reset} onSave={() => formRef.current?.requestSubmit()} />
    </form>
  )
}

/**
 * Snaps the draft back onto the stored row whenever the stored row's *values*
 * change — which, after a save, is the moment `revalidatePath('/profile')` lands.
 *
 * Without it the save bar would survive its own success: the action trims every
 * string, so a field submitted as `"  x  "` comes back as `"x"` and the draft
 * would still read as one unsaved change beside a green "saved" line. Comparing
 * serialised VALUES rather than object identity is the whole trick — the row
 * object is new on every request under `force-dynamic`, so keying on identity
 * would wipe in-progress typing on any unrelated refresh.
 */
function useStoredValues<T extends Record<string, unknown>>(stored: T, setDraft: (next: T) => void): void {
  const key = JSON.stringify(stored)
  const [seen, setSeen] = useState(key)
  if (seen !== key) {
    setSeen(key)
    setDraft(stored)
  }
}

/**
 * The action's own message, never a pre-written one — a zod rejection, an RLS
 * error and a lost session each come back with the reason the server gave.
 */
function ActionResult({ state }: { state: FormState }): JSX.Element | null {
  if (!state) return null
  return (
    <p
      role="status"
      className={cn(
        'flex items-start gap-2 rounded-in border px-3 py-2 text-xs leading-relaxed',
        state.ok
          ? 'border-success-line bg-success-wash text-success-ink'
          : 'border-critical-line bg-critical-wash text-critical-ink',
      )}
    >
      <Icon name={state.ok ? 'check' : 'alert'} size={13} className="mt-[2px] shrink-0" />
      {state.message}
    </p>
  )
}

/**
 * `useFormStatus` only reports for the `<form>` it renders inside, which is why
 * this sits in the tree rather than beside it — and `requestSubmit()` goes
 * through React's own submit interception, so the Server Action still runs.
 */
function StickySave({
  dirty,
  count,
  onSave,
  onReset,
}: {
  dirty: boolean
  count: number
  onSave: () => void
  onReset: () => void
}): JSX.Element {
  const { pending } = useFormStatus()
  return <SaveBar dirty={dirty} count={count} onSave={onSave} onReset={onReset} saving={pending} />
}
