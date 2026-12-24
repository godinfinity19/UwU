'use client'

import { useActionState, useEffect, useRef, type JSX, type ReactNode, type SubmitEvent } from 'react'

import { RevealBlock } from '@/components/motion/Reveal'
import { Card } from '@/components/ui/Card'
import { useSteadyId } from '@/lib/steady-id'

import type { PlatformAnswer } from './actions'
import type { Unanswered } from './platform-requests'
import { ToolAnswer } from './platform-tool'
import type { WaitingServer } from './waiting-view'

export type WaitingWords = { eyebrow: string; title: string; body: string; none: string }
/** The servers that wait, or the sentence that says they could not be read. */
export type Shown<T> = readonly T[] | { readonly unread: string }

/** One kind of server that waits for a person: what the card is for, and each server in a row of its own. */
export function WaitingCard<T extends WaitingServer>({ words, servers, row }: { words: WaitingWords; servers: Shown<T>; row: (server: T) => JSX.Element }): JSX.Element {
  return (
    <RevealBlock>
      <Card>
        <p className="eyebrow">{words.eyebrow}</p>
        <h2 className="mt-2 text-lead font-semibold text-ink-900">{words.title}</h2>
        <p className="mt-2 max-w-[62ch] text-body leading-relaxed text-ink-600">{words.body}</p>
        {'unread' in servers ? (
          <ToolAnswer answer={{ ok: false, text: servers.unread }} />
        ) : servers.length === 0 ? (
          <p className="mt-4 text-body font-medium text-ink-700">{words.none}</p>
        ) : (
          <ul className="mt-5">{servers.map(row)}</ul>
        )}
      </Card>
    </RevealBlock>
  )
}

/**
 * A server that waits, with what is known of it (`children`) and the buttons that say the person looked. What they
 * send back is the server as it was shown, so a word about one that moved on since changes nothing.
 */
export function WaitingRow({
  server,
  send,
  unanswered,
  controls,
  children,
}: {
  server: WaitingServer
  send: (state: unknown, form: FormData) => Promise<PlatformAnswer | Unanswered>
  unanswered: string
  controls: ReactNode
  children: ReactNode
}): JSX.Element {
  const [state, action] = useActionState<PlatformAnswer | Unanswered | null, FormData>(send, null)
  const headingId = useSteadyId()
  // two customers may call their servers the same, so what names a server's buttons is its name with its id
  const serverId = `${headingId}-server`
  const heading = useRef<HTMLHeadingElement>(null)
  const pressed = useRef<HTMLElement | null>(null)
  const answer: PlatformAnswer | null = state && 'kind' in state ? { ok: false, text: unanswered } : state

  // the buttons stand disabled while the word is sent, which drops focus: its answer gives it back to the one pressed,
  // or to the name of the server once the word was taken and the buttons are gone
  useEffect(() => {
    if (state && document.activeElement === document.body) (pressed.current?.isConnected ? pressed.current : heading.current)?.focus()
  }, [state])

  return (
    <li className="rule-dotted py-4 first:pt-0 last:pb-0">
      <h3 ref={heading} id={headingId} tabIndex={-1} dir="auto" className="align-page break-words text-card font-semibold text-ink-900 focus:outline-none">
        {server.name}
      </h3>
      <p className="mt-1 text-mono-xs text-ink-600">
        <span id={serverId} className="ltr-num break-all font-mono">{server.serverId}</span>
      </p>
      <p className="mt-1.5 text-body text-ink-700">{server.since}</p>
      {children}
      {answer?.ok ? null : (
        <form
          action={action}
          onSubmit={(event: SubmitEvent<HTMLFormElement>) => {
            pressed.current = event.nativeEvent.submitter
          }}
          aria-labelledby={`${headingId} ${serverId}`}
          className="mt-4 flex flex-wrap gap-2"
        >
          <input type="hidden" name="server" value={server.serverId} />
          <input type="hidden" name="org" value={server.orgId} />
          <input type="hidden" name="revision" value={server.revision} />
          {controls}
        </form>
      )}
      {answer ? <ToolAnswer answer={answer} /> : null}
    </li>
  )
}
