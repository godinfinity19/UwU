import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { platformCopy } from '@/lib/platform/copy'
import { PrefsProvider } from '@/lib/prefs'

import { HandoverCard, type HandoverCardProps } from './handover-tool'

const words = platformCopy('en').handover
const shown = (props: Partial<HandoverCardProps>): string =>
  renderToStaticMarkup(
    <PrefsProvider initialLocale="en">
      <HandoverCard words={words} answer={null} pending={false} onConfirm={() => {}} {...props} />
    </PrefsProvider>,
  )
const HELD = 'data-hold'

describe('the hand-over card, state by state', () => {
  it('ready: what it does and the button to hold', () => {
    const html = shown({})
    expect(html).toContain(words.title)
    expect(html).toContain(HELD)
    expect(html).not.toContain('role="status"')
  })

  it('working: says so and offers no second press', () => {
    const html = shown({ pending: true })
    expect(html).toContain(words.working)
    expect(html).not.toContain(HELD)
  })

  it('done, or done before: the answer and no button', () => {
    for (const answer of [{ ok: true, done: true, text: 'Done.' }, { ok: false, done: true, text: words.already }]) {
      const html = shown({ answer })
      expect(html).toContain(answer.text.slice(0, 5))
      expect(html).not.toContain(HELD)
    }
  })

  it('refused: why, and the button stays for another press', () => {
    const html = shown({ answer: { ok: false, done: false, text: words.stale } })
    expect(html).toContain('Sign out, sign in again')
    expect(html).toContain(HELD)
  })
})
