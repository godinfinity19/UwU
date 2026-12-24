'use client'

import { useActionState, useEffect, useRef, type JSX, type Ref } from 'react'
import { useFormStatus } from 'react-dom'

import { RevealBlock } from '@/components/motion/Reveal'
import { Button } from '@/components/ui/Button'
import { Card } from '@/components/ui/Card'

import type { PlatformAnswer, PlatformState } from './actions'

export type ToolWords = { eyebrow: string; title: string; body: string; submit: string; working: string }

/**
 * One installation tool: what it does, its button, and what the server said.
 * Every word arrives as a prop from the server page. None of them is in the
 * message table the browser loads on every page (ADR-087).
 */
export function PlatformTool({
  words,
  action,
}: {
  words: ToolWords
  action: (state: PlatformState, formData: FormData) => Promise<PlatformAnswer>
}): JSX.Element {
  const [state, formAction] = useActionState<PlatformState, FormData>(action, null)
  const submit = useRef<HTMLButtonElement>(null)

  // the button stands disabled while the tool runs, which drops focus: its answer gives it back
  useEffect(() => {
    if (state && document.activeElement === document.body) submit.current?.focus()
  }, [state])

  return (
    <RevealBlock>
      <Card>
        <p className="eyebrow">{words.eyebrow}</p>
        <h2 className="mt-2 text-lead font-semibold text-ink-900">{words.title}</h2>
        <p className="mt-2 max-w-[62ch] text-body leading-relaxed text-ink-600">{words.body}</p>

        <form action={formAction} className="mt-5">
          <ToolSubmit ref={submit} idle={words.submit} busy={words.working} />
        </form>

        {state ? <ToolAnswer answer={state} /> : null}
      </Card>
    </RevealBlock>
  )
}

/** What the server said, in its finished sentence: a success in its ink, a refusal or a failure in critical ink. */
export function ToolAnswer({ answer }: { answer: PlatformAnswer }): JSX.Element {
  return (
    <p
      role="status"
      className={
        answer.ok
          ? 'mt-4 rounded-in border border-success-line bg-success-wash/70 px-4 py-3 text-body leading-relaxed text-success-ink'
          : 'mt-4 rounded-in border border-critical-line bg-critical-wash/70 px-4 py-3 text-body leading-relaxed text-critical-ink'
      }
    >
      {answer.text}
    </p>
  )
}

/**
 * A tool's button, saying it is at work while its form is sent. In a form with more than one, each says what it stands
 * for (`name`, `value`), and only the one that was pressed is at work.
 */
export function ToolSubmit({
  idle,
  busy,
  name,
  value,
  ref,
}: {
  idle: string
  busy: string
  name?: string
  value?: string
  ref?: Ref<HTMLButtonElement>
}): JSX.Element {
  const { pending, data } = useFormStatus()
  const isPressed = pending && (name === undefined || data?.get(name) === value)
  return (
    <Button ref={ref} type="submit" variant="outline" disabled={pending} name={name} value={value}>
      {isPressed ? busy : idle}
    </Button>
  )
}
