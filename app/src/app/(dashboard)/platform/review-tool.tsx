'use client'

import { useActionState, useEffect, useRef, type JSX } from 'react'

import { RevealBlock } from '@/components/motion/Reveal'
import { Card } from '@/components/ui/Card'
import { useSteadyId } from '@/lib/steady-id'

import { endReviewAction, type PlatformAnswer, type PlatformState } from './actions'
import { orUnanswered, type Unanswered } from './platform-requests'
import { ToolAnswer, ToolSubmit } from './platform-tool'
import type { ReviewView } from './review-view'

export type ReviewWords = { eyebrow: string; title: string; body: string; lead: string; submit: string; working: string; none: string; unanswered: string }
/** The handovers that wait, or the sentence that says they could not be read. */
export type ReviewsShown = readonly ReviewView[] | { readonly unread: string }

const endReviewOf = orUnanswered(endReviewAction, 'review')

/**
 * The handovers that wait for a person (ADR-201): a post that left a server on its way to its owner, and no answer said
 * whether the platform took it. Each waits on its own, with where to look and one button that says it was looked at.
 * Every word arrives from the server, as the other tools' do (ADR-087).
 */
export function ReviewTool({ words, reviews }: { words: ReviewWords; reviews: ReviewsShown }): JSX.Element {
  return (
    <RevealBlock>
      <Card>
        <p className="eyebrow">{words.eyebrow}</p>
        <h2 className="mt-2 text-lead font-semibold text-ink-900">{words.title}</h2>
        <p className="mt-2 max-w-[62ch] text-body leading-relaxed text-ink-600">{words.body}</p>
        {'unread' in reviews ? (
          <ToolAnswer answer={{ ok: false, text: reviews.unread }} />
        ) : reviews.length === 0 ? (
          <p className="mt-4 text-body font-medium text-ink-700">{words.none}</p>
        ) : (
          <ul className="mt-5">
            {reviews.map((review) => (
              <ReviewRow key={`${review.serverId} ${review.revision}`} review={review} words={words} />
            ))}
          </ul>
        )}
      </Card>
    </RevealBlock>
  )
}

function ReviewRow({ review, words }: { review: ReviewView; words: ReviewWords }): JSX.Element {
  const [state, send] = useActionState<PlatformState | Unanswered, FormData>(endReviewOf, null)
  const headingId = useSteadyId()
  const heading = useRef<HTMLHeadingElement>(null)
  const submit = useRef<HTMLButtonElement>(null)
  const answer: PlatformAnswer | null = state && 'kind' in state ? { ok: false, text: words.unanswered } : state

  // the button stands disabled while the word is sent, which drops focus: its answer gives it back, to the name of the
  // handover once the word was taken and the button is gone
  useEffect(() => {
    if (state && document.activeElement === document.body) (submit.current ?? heading.current)?.focus()
  }, [state])

  return (
    <li className="rule-dotted py-4 first:pt-0 last:pb-0">
      <h3 ref={heading} id={headingId} tabIndex={-1} dir="auto" className="align-page break-words text-card font-semibold text-ink-900 focus:outline-none">
        {review.name}
      </h3>
      <p className="mt-1 text-mono-xs text-ink-600">
        <span className="ltr-num break-all font-mono">{review.serverId}</span>
      </p>
      <p className="mt-1.5 text-body text-ink-700">{review.since}</p>

      {review.posts.length > 0 ? (
        <div className="mt-3">
          <p className="text-xs font-medium text-ink-700">{words.lead}</p>
          <ul className="mt-1 space-y-1">
            {review.posts.map((post, index) => (
              <li key={index} className="max-w-[62ch] text-body leading-relaxed text-ink-900">
                {post}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {review.notes.map((note) => (
        <p key={note} className="mt-3 max-w-[62ch] text-body leading-relaxed text-ink-700">
          {note}
        </p>
      ))}

      {answer?.ok ? null : (
        <form action={send} aria-labelledby={headingId} className="mt-4">
          <input type="hidden" name="server" value={review.serverId} />
          <input type="hidden" name="org" value={review.orgId} />
          <input type="hidden" name="revision" value={review.revision} />
          {review.starts.map((start) => (
            <input key={start} type="hidden" name="start" value={start} />
          ))}
          <ToolSubmit ref={submit} idle={words.submit} busy={words.working} />
        </form>
      )}
      {answer ? <ToolAnswer answer={answer} /> : null}
    </li>
  )
}
