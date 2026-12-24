'use client'

import type { JSX } from 'react'

import { endReviewAction } from './actions'
import { orUnanswered } from './platform-requests'
import { ToolSubmit } from './platform-tool'
import type { ReviewView } from './review-view'
import { WaitingCard, WaitingRow, type Shown, type WaitingWords } from './waiting-card'

export type ReviewWords = WaitingWords & { lead: string; submit: string; working: string; unanswered: string }

const endReviewOf = orUnanswered(endReviewAction, 'review')

/**
 * The handovers that wait for a person (ADR-201): a post that left a server on its way to its owner, and no answer said
 * whether the platform took it. Each waits on its own, with where to look and one button that says it was looked at.
 * Every word arrives from the server, as the other tools' do (ADR-087).
 */
export function ReviewTool({ words, reviews }: { words: ReviewWords; reviews: Shown<ReviewView> }): JSX.Element {
  return <WaitingCard words={words} servers={reviews} row={(review) => <ReviewRow key={`${review.serverId} ${review.revision}`} review={review} words={words} />} />
}

function ReviewRow({ review, words }: { review: ReviewView; words: ReviewWords }): JSX.Element {
  const controls = (
    <>
      {review.starts.map((start) => (
        <input key={start} type="hidden" name="start" value={start} />
      ))}
      <ToolSubmit idle={words.submit} busy={words.working} />
    </>
  )
  return (
    <WaitingRow server={review} send={endReviewOf} unanswered={words.unanswered} controls={controls}>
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
    </WaitingRow>
  )
}
