'use client'

import type { JSX } from 'react'

import { tellStopAction } from './actions'
import { orUnanswered } from './platform-requests'
import { ToolSubmit } from './platform-tool'
import type { StopView } from './stop-view'
import { WaitingCard, WaitingRow, type Shown, type WaitingWords } from './waiting-card'

export type StopWords = WaitingWords & { working: string; goOn: string; taken: string; notTaken: string; unanswered: string }

const tellStopOf = orUnanswered(tellStopAction, 'stop')

/**
 * The servers whose return stopped where no program can finish it (ADR-221): a rebuild that did not come up, or a
 * reinstall nobody answered for. Each says what to look for at the provider. A rebuild goes on with one button; of a
 * reinstall the person says which it was.
 */
export function StopTool({ words, stops }: { words: StopWords; stops: Shown<StopView> }): JSX.Element {
  return <WaitingCard words={words} servers={stops} row={(stop) => <StopRow key={`${stop.serverId} ${stop.revision}`} stop={stop} words={words} />} />
}

function StopRow({ stop, words }: { stop: StopView; words: StopWords }): JSX.Element {
  const controls = (
    <>
      <input type="hidden" name="step" value={stop.step} />
      {stop.step === 'reinstall' ? (
        <>
          <ToolSubmit name="found" value="taken" idle={words.taken} busy={words.working} />
          <ToolSubmit name="found" value="not-taken" idle={words.notTaken} busy={words.working} />
        </>
      ) : (
        <ToolSubmit idle={words.goOn} busy={words.working} />
      )}
    </>
  )
  return (
    <WaitingRow server={stop} send={tellStopOf} unanswered={words.unanswered} controls={controls}>
      <p className="mt-3 max-w-[62ch] text-body leading-relaxed text-ink-900">{stop.look}</p>
    </WaitingRow>
  )
}
