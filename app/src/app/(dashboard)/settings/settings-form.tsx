'use client'

import Link from 'next/link'
import { useMemo, useRef, useState } from 'react'
import { useFormState, useFormStatus } from 'react-dom'

import { cn } from '@/lib/cn'
import { TIMEZONES } from '@/lib/constants'
import { useLabels } from '@/lib/prefs'
import { useStudio } from '@/lib/studio/provider'
import type { AiProvider, AutomationLevel, Settings } from '@/types/db'
import { CapabilityNote } from '@/components/ui/Capability'
import { ChipGroup, fieldClass, FormPage, FormRow, FormSection, SaveBar, Toggle, useDraft } from '@/components/ui/Form'
import { Icon } from '@/components/ui/Icon'
import { Segmented } from '@/components/ui/Segmented'
import { saveSettings, type FormState } from './actions'

/**
 * Settings — the parts that do nothing are marked as doing nothing.
 *
 * This page used to be the product's largest lie: values written to the database
 * that nothing ever read, so changing them felt like configuring the system and
 * configured nothing. That is worse than a missing feature, because the owner
 * stops trusting *every* control once they find one that fakes it.
 *
 * So each control here says which half of it is wired. Three states occur:
 *
 *  · **written and read** — the daily limit and the confirmation step. Both are
 *    enforced in `evaluatePublishGuard()`, which `publishClipToTargets()` now
 *    calls before anything leaves the building. They carry no warning.
 *  · **written, never read** — automation level, the AI provider pair, the
 *    default platforms. The value round-trips honestly; a `CapabilityNote` names
 *    the missing consumer.
 *  · **partial** — the timezone, which decides the day boundary of the daily
 *    limit but not the launch moment of a scheduled post.
 *
 * Every control is a real named input inside one real `<form>`, because the zod
 * schema in `./actions.ts` parses by field NAME — a renamed input stops saving
 * without failing.
 */

/**
 * The three platforms `saveSettings` accepts.
 *
 * `lib/constants.PLATFORMS` lists five, but the zod enum behind this form only
 * admits these three, so offering Snapchat or Instagram here would produce a
 * chip that fails the whole save with "Invalid settings" and no clue which
 * field did it. Narrow the offer instead of shipping a trap.
 */
const WRITABLE_PLATFORMS = ['youtube', 'tiktok', 'facebook'] as const
type WritablePlatform = (typeof WRITABLE_PLATFORMS)[number]

const isWritablePlatform = (p: string): p is WritablePlatform =>
  (WRITABLE_PLATFORMS as readonly string[]).includes(p)

const AUTOMATION_ITEMS: { key: AutomationLevel; label: string }[] = [
  { key: 'manual', label: 'Manual' },
  { key: 'review', label: 'Review' },
  { key: 'auto', label: 'Auto' },
]

const PROVIDER_ITEMS: { key: AiProvider; label: string }[] = [
  { key: 'gemini', label: 'Gemini' },
  { key: 'nim', label: 'nim' },
  { key: 'ollama', label: 'ollama' },
]

type SettingsDraft = {
  automationLevel: AutomationLevel
  dailyPostLimit: number
  defaultPlatforms: WritablePlatform[]
  timezone: string
  aiPrimary: AiProvider
  aiFallback: AiProvider
  requirePublishConfirmation: boolean
}

export function SettingsForm({ settings }: { settings: Settings | null }): JSX.Element {
  const [state, formAction] = useFormState<FormState, FormData>(saveSettings, null)
  const { view } = useStudio()
  const L = useLabels()
  const formRef = useRef<HTMLFormElement>(null)

  /**
   * The baseline is derived from the row, so a successful save — which
   * revalidates `/settings` and re-renders this component with the new row —
   * makes `changed` empty and retires the save bar on its own. The bar leaving
   * IS the confirmation, which is why nothing here fakes a success message.
   */
  const baseline = useMemo<SettingsDraft>(
    () => ({
      automationLevel: settings?.automation_level ?? 'manual',
      dailyPostLimit: settings?.daily_post_limit ?? 5,
      defaultPlatforms: (settings?.default_platforms ?? []).filter(isWritablePlatform),
      timezone: settings?.timezone ?? 'Africa/Cairo',
      // Gemini is the only provider with an implementation, so it is also the
      // only honest default for a workspace that has never chosen one.
      aiPrimary: settings?.ai_primary_provider ?? 'gemini',
      aiFallback: settings?.ai_fallback_provider ?? 'gemini',
      requirePublishConfirmation: settings?.require_publish_confirmation ?? true,
    }),
    [settings],
  )

  const { draft, set, setDraft, changed, dirty, reset } = useDraft(baseline)
  useStoredValues(baseline, setDraft)

  return (
    <form ref={formRef} action={formAction}>
      <FormPage>
        <FormSection title="Automation" hint="The level of human involvement required for each run.">
          <FormRow label="Automation level">
            <Segmented<AutomationLevel>
              label="Automation level"
              grow={false}
              value={draft.automationLevel}
              onChange={(v) => set('automationLevel', v)}
              items={AUTOMATION_ITEMS}
            />
            <input type="hidden" name="automation_level" value={draft.automationLevel} />
          </FormRow>
          <CapabilityNote id="settings.automationAuto" />
          <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-500">
            <Icon name="lock" size={12} className="mt-[2px] shrink-0" />
            Even on &ldquo;Auto&rdquo;, publishing passes through the server guard — no code path publishes without consulting the guard first.
          </p>
        </FormSection>

        <FormSection title="Publishing Limits" hint="The two guardrails actively enforced on the server.">
          <FormRow
            label="Daily post limit"
            htmlFor="daily_post_limit"
            hint={`Published today: ${view.todayCount}. 0 means unlimited.`}
          >
            <input
              id="daily_post_limit"
              name="daily_post_limit"
              type="number"
              min={0}
              max={100}
              value={draft.dailyPostLimit}
              onChange={(e) => set('dailyPostLimit', Number(e.target.value))}
              className={`${fieldClass} ltr-num max-w-[120px]`}
            />
          </FormRow>

          <FormRow
            label="Confirm before publishing"
            aside={
              <Toggle
                checked={draft.requirePublishConfirmation}
                label="Confirm before publishing"
                onChange={(v) => set('requirePublishConfirmation', v)}
              />
            }
          >
            <p className="text-xs leading-relaxed text-ink-500">
              Requires an explicit human confirmation step before any publish — the server guard rejects unconfirmed requests.
            </p>
            {/* An unchecked checkbox is absent from FormData, and the action reads
                `=== 'on'` — so the off state is a missing input, not a `false`. */}
            {draft.requirePublishConfirmation ? (
              <input type="hidden" name="require_publish_confirmation" value="on" />
            ) : null}
          </FormRow>

          <p className="flex items-start gap-2 rounded-in border border-success-line bg-success-wash/60 px-3 py-2 text-xs leading-relaxed text-success-ink">
            <Icon name="shield" size={13} className="mt-[2px] shrink-0" />
            <span>
              Both settings are enforced server-side in{' '}
              <code className="ltr font-mono">evaluatePublishGuard()</code> — every publish request passes through them, even if called outside the UI.
            </span>
          </p>

          <FormRow label="Default platforms" hint="Intended to pre-select these platforms when opening the publish modal.">
            <ChipGroup<WritablePlatform>
              label="Default platforms"
              value={draft.defaultPlatforms}
              onChange={(v) => set('defaultPlatforms', v)}
              options={WRITABLE_PLATFORMS.map((p) => ({ key: p, label: L.platform(p) }))}
            />
            {draft.defaultPlatforms.map((p) => (
              <input key={p} type="hidden" name="default_platforms" value={p} />
            ))}
          </FormRow>
          <CapabilityNote id="settings.defaultPlatforms" />
          <p className="text-xs leading-relaxed text-ink-500">
            Snapchat and Instagram are omitted here because the database column schema only accepts these three platforms.
          </p>
        </FormSection>

        <FormSection title="Timezone" hint="Determines the start of the day when counting against the daily post limit.">
          <FormRow label="Timezone" htmlFor="timezone">
            <select
              id="timezone"
              name="timezone"
              value={draft.timezone}
              onChange={(e) => set('timezone', e.target.value)}
              className={`${fieldClass} max-w-[260px]`}
            >
              {TIMEZONES.map((tz) => (
                <option key={tz} value={tz}>
                  {tz}
                </option>
              ))}
            </select>
          </FormRow>
          <CapabilityNote id="settings.timezone" />
        </FormSection>

        <FormSection title="AI Provider" hint="Primary and fallback providers, both stored in the same settings row.">
          <FormRow label="Primary">
            <Segmented<AiProvider>
              label="Primary provider"
              grow={false}
              value={draft.aiPrimary}
              onChange={(v) => set('aiPrimary', v)}
              items={PROVIDER_ITEMS}
            />
            <input type="hidden" name="ai_primary_provider" value={draft.aiPrimary} />
          </FormRow>
          <FormRow label="Fallback">
            <Segmented<AiProvider>
              label="Fallback provider"
              grow={false}
              value={draft.aiFallback}
              onChange={(v) => set('aiFallback', v)}
              items={PROVIDER_ITEMS}
            />
            <input type="hidden" name="ai_fallback_provider" value={draft.aiFallback} />
          </FormRow>
          <CapabilityNote id="settings.aiProvider" />
        </FormSection>

        <ActionResult state={state} />

        <p className="flex items-start gap-2 text-xs leading-relaxed text-ink-500">
          <Icon name="info" size={13} className="mt-[2px] shrink-0" />
          <span>
            The complete list of documented capability gaps across the product is available in the{' '}
            <Link href="/help" className="font-medium text-ink-900 underline underline-offset-2">
              Guide
            </Link>
            .
          </span>
        </p>
      </FormPage>

      <StickySave dirty={dirty} count={changed.length} onReset={reset} onSave={() => formRef.current?.requestSubmit()} />
    </form>
  )
}

/**
 * Snaps the draft back onto the stored row whenever the stored row's *values*
 * change — which, after a save, is the moment `revalidatePath('/settings')` lands.
 *
 * Without it the save bar could survive its own success: the action normalises
 * what it writes (a cleared number box submits as `0`, the DB returns `0`), and a
 * bar reading "1 unsaved change" beside a green "saved" line is a
 * contradiction. Comparing serialised VALUES rather than object identity is the
 * whole trick — the row object is new on every request under `force-dynamic`, so
 * keying on identity would wipe in-progress edits on any unrelated refresh.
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
 * The action's own message, never a pre-written one.
 *
 * A save that failed zod, or hit an RLS error, or lost the session, all come back
 * here with the reason the server gave. Inventing "Saved" on the client is how
 * a form ends up reporting success for a row that was never written.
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
 * The save bar, wired to the real submit.
 *
 * `useFormStatus` only reports for the `<form>` it is rendered inside, which is
 * why this lives in the tree rather than beside it — and `requestSubmit()` goes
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
