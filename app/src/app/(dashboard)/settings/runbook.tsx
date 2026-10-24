'use client'

import type { JSX, ReactNode } from 'react'

import type { ActionState } from '@/lib/action-result'
import { useT } from '@/lib/prefs'

/**
 * The parts of an operator card — a numbered step, a value to copy, and the
 * line that says what the server answered. Two cards use them (key rotation
 * and the hosting provider): each is a short runbook whose last step is a
 * button, so they read the same way.
 *
 * Identifiers stay out of the sentences: a secret name or a command is shown
 * as code under the step that uses it, so an Arabic sentence never has to carry
 * an English identifier through its bidi run.
 */

export function RunbookStep({ n, text, children }: { n: number; text: string; children?: ReactNode }): JSX.Element {
  return (
    <li className="flex gap-2">
      <span className="tnum shrink-0 font-semibold text-ink-900">{n}.</span>
      <div className="flex min-w-0 flex-col gap-[6px]">
        <span>{text}</span>
        {children}
      </div>
    </li>
  )
}

/** A command or a secret name: left-to-right inside either language, and wraps instead of overflowing on a phone. */
export function RunbookCode({ children }: { children: ReactNode }): JSX.Element {
  return (
    <code dir="ltr" className="block self-start break-all rounded-sm bg-ink-50 px-2 py-1 text-start font-mono text-mono-xs text-ink-700">
      {children}
    </code>
  )
}

/** What the server said — its own words, never a sentence the page wrote in advance. */
export function ActionStatus({ state }: { state: ActionState }): JSX.Element | null {
  const t = useT()
  if (!state) return null
  return (
    <p
      role="status"
      className={
        state.ok
          ? 'mt-4 rounded-in border border-success-line bg-success-wash/70 px-4 py-3 text-body leading-relaxed text-success-ink'
          : 'mt-4 rounded-in border border-critical-line bg-critical-wash/70 px-4 py-3 text-body leading-relaxed text-critical-ink'
      }
    >
      {t(state.key, state.params)}
    </p>
  )
}
