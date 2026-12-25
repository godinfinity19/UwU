'use client'

import { startTransition, useActionState, useRef, type JSX, type Ref } from 'react'

import { RevealBlock } from '@/components/motion/Reveal'
import { Card } from '@/components/ui/Card'
import { HoldButton } from '@/components/ui/HoldButton'
import { useT } from '@/lib/prefs'
import { useSteadyId } from '@/lib/steady-id'

import { ToolAnswer } from '../platform-tool'
import { handOverSettingsAction, type HandoverAnswer } from './actions'

export type HandoverWords = { eyebrow: string; title: string; body: string; hold: string; working: string; unanswered: string }

/**
 * A press, answered by the server or by nobody. One that never answered may have been done, so the card says that
 * instead of the page's error words. Unlike the other tools' cards, nothing is told to the error tracker.
 */
async function handOver(words: HandoverWords, form: FormData): Promise<HandoverAnswer> {
  try {
    return await handOverSettingsAction(null, form)
  } catch {
    return { ok: false, done: false, text: words.unanswered }
  }
}

/** The hand-over of the site's settings to our own server: one held press. Every word arrives from the server. */
export function HandoverTool({ words }: { words: HandoverWords }): JSX.Element {
  const [answer, send, pending] = useActionState<HandoverAnswer | null, FormData>((_state, form) => handOver(words, form), null)
  const heading = useRef<HTMLHeadingElement>(null)

  const confirm = (): void => {
    // the button leaves once it is held: focus stays on the card, ahead of the answer
    heading.current?.focus()
    startTransition(() => send(new FormData()))
  }

  return <HandoverCard words={words} answer={answer} pending={pending} onConfirm={confirm} headingRef={heading} />
}

export type HandoverCardProps = {
  words: HandoverWords
  answer: HandoverAnswer | null
  pending: boolean
  onConfirm: () => void
  headingRef?: Ref<HTMLHeadingElement>
}

/** The card in each of its states: ready, working, refused with why (and ready again), done. */
export function HandoverCard({ words, answer, pending, onConfirm, headingRef }: HandoverCardProps): JSX.Element {
  const t = useT()
  const hintId = useSteadyId()

  return (
    <RevealBlock>
      <Card>
        <p className="eyebrow">{words.eyebrow}</p>
        <h2 ref={headingRef} tabIndex={-1} className="mt-2 text-lead font-semibold text-ink-900 focus:outline-none">
          {words.title}
        </h2>
        <p className="mt-2 max-w-[62ch] text-body leading-relaxed text-ink-600">{words.body}</p>

        {!pending && !answer?.done ? (
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-2">
            <HoldButton label={words.hold} icon="lock" describedBy={hintId} onConfirm={onConfirm} />
            <span id={hintId} className="text-xs font-medium text-ink-700">
              {t('pub.hold.hint')}
            </span>
          </div>
        ) : null}

        {pending ? (
          <p role="status" className="mt-4 text-body leading-relaxed text-ink-700">
            {words.working}
          </p>
        ) : answer ? (
          <ToolAnswer answer={answer} />
        ) : null}
      </Card>
    </RevealBlock>
  )
}
