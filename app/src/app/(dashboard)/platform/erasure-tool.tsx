'use client'

import { startTransition, useActionState, useEffect, useRef, useState, type JSX } from 'react'

import { RevealBlock } from '@/components/motion/Reveal'
import { Card } from '@/components/ui/Card'
import { HoldButton } from '@/components/ui/HoldButton'
import type { IconName } from '@/components/ui/Icon'
import { Field, inputClass } from '@/components/ui/Modal'
import { StatusPill, type Tone } from '@/components/ui/Pill'
import { useT } from '@/lib/prefs'
import { useSteadyId } from '@/lib/steady-id'
import type { ErasureFate } from '@/types/db'

import { eraseAccountAction, planAccountErasureAction, type ErasurePlanState, type PlatformState } from './actions'
import type { ErasurePlanView, ErasureRow } from './erasure-plan'
import { orUnanswered, type Unanswered } from './platform-requests'
import { ToolAnswer, ToolSubmit } from './platform-tool'

export type ErasureWords = {
  eyebrow: string
  title: string
  body: string
  field: string
  submit: string
  working: string
  outsideLead: string
  hold: string
  erasing: string
  unanswered: { plan: string; erase: string }
}

const readPlanOf = orUnanswered(planAccountErasureAction, 'plan')
const eraseWith = orUnanswered(eraseAccountAction, 'erase')

/** The longest words the field takes: the longest address an account can have. */
const WORDS_MAX = 320

/** Each fate's mark: never its colour alone (the pill carries a glyph and the word). */
const FATE_LOOK: Record<ErasureFate, { tone: Tone; icon: IconName }> = {
  erase: { tone: 'bad', icon: 'trash' },
  leave: { tone: 'ok', icon: 'check' },
  refuse: { tone: 'warn', icon: 'alert' },
  held: { tone: 'warn', icon: 'lock' },
}

/**
 * The account erasure (PRD-61, ADR-196): the person's address or id, the plan the server reads for it, and the one
 * action that cannot be taken back, held until it fills. A confirmation sends back the plan it was shown, and its
 * answer stands under that reading only: a plan read again is a new reading, with its own hold. Every word arrives
 * from the server, as the other tools' do (ADR-087).
 */
export function ErasureTool({ words, initial = null }: { words: ErasureWords; initial?: ErasurePlanState }): JSX.Element {
  const [planned, readPlan, reading] = useActionState<ErasurePlanState | Unanswered, FormData>(readPlanOf, initial)
  const [answer, erase, erasing] = useActionState<PlatformState | Unanswered, FormData>(eraseWith, null)
  const [who, setWho] = useState('')
  const [confirmed, setConfirmed] = useState<string | null>(null)
  const field = useRef<HTMLInputElement>(null)
  // a plan the page was opened with is not news: focus moves only to a plan the administrator asked for
  const shownFirst = useRef(initial?.kind === 'plan' ? initial.view.read : null)
  const view = planned?.kind === 'plan' ? planned.view : null

  // the button stands disabled while the plan is read, which drops focus: a sentence answering the words gives it
  // back to the field, where they are corrected (a plan takes it to its own heading)
  useEffect(() => {
    if ((planned?.kind === 'said' || planned?.kind === 'unanswered') && document.activeElement === document.body) field.current?.focus()
  }, [planned])

  const confirm = (plan: ErasurePlanView): void => {
    const form = new FormData()
    form.set('account', plan.account.id)
    for (const id of plan.erase) form.append('erase', id)
    setConfirmed(plan.read)
    startTransition(() => erase(form))
  }

  return (
    <RevealBlock>
      <Card>
        <p className="eyebrow">{words.eyebrow}</p>
        <h2 className="mt-2 text-lead font-semibold text-ink-900">{words.title}</h2>
        <p className="mt-2 max-w-[62ch] text-body leading-relaxed text-ink-600">{words.body}</p>

        <form action={readPlan} className="mt-5 flex max-w-[62ch] flex-wrap items-end gap-3">
          <Field label={words.field} className="min-w-0 grow basis-64">
            <input
              ref={field}
              name="who"
              value={who}
              onChange={(event) => setWho(event.target.value)}
              maxLength={WORDS_MAX}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              dir="ltr"
              className={inputClass}
            />
          </Field>
          <ToolSubmit idle={words.submit} busy={words.working} />
        </form>

        {planned?.kind === 'said' ? <ToolAnswer answer={planned.answer} /> : null}
        {planned?.kind === 'unanswered' ? <ToolAnswer answer={{ ok: false, text: words.unanswered.plan }} /> : null}
        {view ? (
          <PlanShown
            key={view.read}
            view={view}
            words={words}
            focusOnArrival={view.read !== shownFirst.current}
            busy={reading || erasing}
            confirmed={confirmed === view.read}
            erasing={confirmed === view.read && erasing}
            answer={confirmed === view.read ? answer : null}
            onConfirm={() => confirm(view)}
          />
        ) : null}
      </Card>
    </RevealBlock>
  )
}

/** One reading of the plan: whose account, each organization's fate, what holding the button does, and its answer. */
function PlanShown({
  view,
  words,
  focusOnArrival,
  busy,
  confirmed,
  erasing,
  answer,
  onConfirm,
}: {
  view: ErasurePlanView
  words: ErasureWords
  focusOnArrival: boolean
  busy: boolean
  confirmed: boolean
  erasing: boolean
  answer: PlatformState | Unanswered
  onConfirm: () => void
}): JSX.Element {
  const t = useT()
  const headingId = useSteadyId()
  const hintId = useSteadyId()
  const heading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (focusOnArrival) heading.current?.focus()
  }, [focusOnArrival])

  return (
    <section aria-labelledby={headingId} className="mt-6 border-t border-ink-150 pt-5">
      <h3 ref={heading} id={headingId} tabIndex={-1} dir="auto" className="align-page break-words text-card font-semibold text-ink-900 focus:outline-none">
        {view.account.email ?? view.account.id}
      </h3>
      {view.account.email ? (
        <p className="mt-1 text-mono-xs text-ink-600">
          <span className="ltr-num break-all font-mono">{view.account.id}</span>
        </p>
      ) : null}

      {view.rows.length > 0 ? (
        <ul className="mt-4">
          {view.rows.map((row) => (
            <PlanRow key={row.id} row={row} lead={words.outsideLead} />
          ))}
        </ul>
      ) : null}

      <p className={view.canErase ? 'mt-4 max-w-[62ch] text-body leading-relaxed text-ink-700' : 'mt-4 max-w-[62ch] text-body leading-relaxed text-critical-ink'}>
        {view.verdict}
      </p>

      {view.canErase && !confirmed ? (
        <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2">
          <HoldButton
            label={words.hold}
            icon="trash"
            disabled={busy}
            describedBy={hintId}
            onConfirm={() => {
              // the button leaves once it is held: focus stays in the plan it confirmed, ahead of the answer
              heading.current?.focus()
              onConfirm()
            }}
          />
          <span id={hintId} className="text-xs font-medium text-ink-700">
            {t('pub.hold.hint')}
          </span>
        </div>
      ) : null}

      {erasing ? (
        <p role="status" className="mt-4 text-body leading-relaxed text-ink-700">
          {words.erasing}
        </p>
      ) : answer ? (
        <ToolAnswer answer={'kind' in answer ? { ok: false, text: words.unanswered.erase } : answer} />
      ) : null}
    </section>
  )
}

/** An organization of the plan: its name and id, its fate in a word and a sentence, and what goes first. */
function PlanRow({ row, lead }: { row: ErasureRow; lead: string }): JSX.Element {
  const look = FATE_LOOK[row.fate]
  return (
    <li className="rule-dotted py-3 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5">
        <p dir="auto" className="align-page min-w-0 break-words text-body font-semibold text-ink-900">
          {row.name}
        </p>
        <StatusPill tone={look.tone} icon={look.icon}>
          {row.label}
        </StatusPill>
      </div>
      <p className="text-mono-xs text-ink-600">
        <span className="ltr-num break-all font-mono">{row.id}</span>
      </p>
      <p className="mt-1.5 max-w-[62ch] text-body leading-relaxed text-ink-700">{row.line}</p>
      {row.outside.length > 0 ? (
        <div className="mt-2">
          <p className="text-xs font-medium text-ink-700">{lead}</p>
          <dl className="mt-1 flex flex-wrap gap-x-5 gap-y-1">
            {row.outside.map((item) => (
              <div key={item.label} className="flex items-baseline gap-1.5">
                <dt className="text-xs text-ink-600">{item.label}</dt>
                <dd className="tnum text-body font-semibold text-ink-900">{item.count}</dd>
              </div>
            ))}
          </dl>
        </div>
      ) : null}
    </li>
  )
}
