'use client'

import { useMemo, useRef, useState } from 'react'
import { useFormState, useFormStatus } from 'react-dom'

import { cn } from '@/lib/cn'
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

const DEVICE_LABELS_EN: Record<Device, string> = {
  phone: 'Phone',
  computer: 'Computer',
  both: 'Phone & Computer',
}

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
      <Callout icon="alert" tone="warn" title="Saved to database — not yet wired into AI prompts">
        Every field here is saved to the database and returned verbatim, but no code currently injects it into the AI
        prompt — neither during moment selection nor caption writing. The active caption policy is currently hardcoded
        inside the n8n workflow itself rather than read from this page.
      </Callout>

      <FormPage className="pt-5">
        <FormSection title="Niche & Description" hint="The first context any model should read. A precise description reduces false-positive clips.">
          <FormRow label="Niche" htmlFor="niche" hint="A short phrase — e.g. entrepreneurship, cooking, technology.">
            <input
              id="niche"
              name="niche"
              value={draft.niche}
              onChange={(e) => set('niche', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
          <FormRow
            label="Content description"
            htmlFor="content_description"
            hint="A short paragraph. Describe what you actually make, not what you hope to make."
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

        <FormSection title="Goal & Audience" hint="Meant to guide moment ranking: clips that serve your main goal score higher.">
          <FormRow label="Primary goal" htmlFor="main_goal" hint="e.g. audience growth, direct sales, brand awareness.">
            <input
              id="main_goal"
              name="main_goal"
              value={draft.main_goal}
              onChange={(e) => set('main_goal', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
          <FormRow
            label="Target audience"
            htmlFor="target_audience"
            hint="Age, region, and stage — all shape the phrasing and tone."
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
              rewrite a stored value the first time it saved. */}
          <FormRow
            label="Languages"
            htmlFor="languages"
            hint="Comma-separated — e.g. Arabic, English. This does not change the dashboard UI language."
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
          title="Tone & Guardrails"
          hint="The most important section on this page — once wired to the prompt, this tone will govern every caption."
        >
          <FormRow label="Content tone" htmlFor="tone" hint="e.g. friendly, professional, calm.">
            <input
              id="tone"
              name="tone"
              value={draft.tone}
              onChange={(e) => set('tone', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
          <FormRow
            label="Notes & restrictions"
            htmlFor="notes"
            hint="Write them exactly as you want the model to read them — saved verbatim without paraphrasing."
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
              Active restrictions are currently written inside the workflow prompt, with no post-generation filter —
              <strong className="font-semibold"> your human review in the Pipeline is the real line of defense</strong>, not this text field.
            </span>
          </p>
        </FormSection>

        <FormSection title="Production" hint="Cadence, budget, and equipment — context for your tools and plan.">
          {/* Free text, not a number: the column is text and the dashboard reads
              the first integer out of it. A number input would throw the words
              away — "3 clips per day" would come back as "3". */}
          <FormRow label="Posting frequency" htmlFor="posting_frequency" hint="Free text — e.g. 3 clips per week.">
            <input
              id="posting_frequency"
              name="posting_frequency"
              value={draft.posting_frequency}
              onChange={(e) => set('posting_frequency', e.target.value)}
              className={fieldClass}
            />
          </FormRow>
          <FormRow
            label="Monthly budget"
            htmlFor="budget_monthly"
            hint={
              draft.budget_monthly.trim() === '' || !Number.isFinite(budgetUsd)
                ? 'In USD. Leave blank if undecided.'
                : `Displayed as ${money(fx(budgetUsd), currency, locale)}`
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
          <FormRow label="Available devices" htmlFor="device">
            <select
              id="device"
              name="device"
              value={draft.device}
              onChange={(e) => set('device', e.target.value as '' | Device)}
              className={`${fieldClass} max-w-[220px]`}
            >
              <option value="">— Select —</option>
              {DEVICES.map((d) => (
                <option key={d} value={d}>
                  {DEVICE_LABELS_EN[d]}
                </option>
              ))}
            </select>
          </FormRow>
          <FormRow label="Current workflow" htmlFor="current_plan" hint="How are you producing content right now?">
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
