import { describe, expect, it } from 'vitest'

import type { Stop, StopStep } from '@/lib/ops/stops'
import { platformCopy } from '@/lib/platform/copy'

import { stopViews } from './stop-view'

const STOP: Stop = {
  serverId: '6f1d3c2a-8b4e-4c1f-9a7d-2e5b8c9d0f11',
  orgId: '11111111-1111-4111-8111-111111111111',
  revision: 9,
  organization: 'Nora Shop',
  step: 'rebuilding',
  since: '2026-12-24T08:00:00.000Z',
}
const only = (stop: Stop, locale: 'en' | 'ar' = 'en') => stopViews(platformCopy(locale), locale, [stop])[0]

describe('a stopped server in words', () => {
  it('says whose server it is, since when it waits, and what to look for', () => {
    expect(only(STOP)).toEqual({
      serverId: STOP.serverId,
      orgId: STOP.orgId,
      revision: 9,
      step: 'rebuilding',
      name: 'Nora Shop',
      since: 'Waiting since 24 Dec 2026, 10:00.',
      look: expect.stringMatching(/did not come up within three hours/),
    })
  })

  it('says something of its own at each step, and when an unanswered reinstall was sent', () => {
    const looks = (['rebuilding', 'verifying', 'reinstall'] as const satisfies readonly StopStep[]).map((step) => only({ ...STOP, step })?.look)
    expect(new Set(looks).size).toBe(3)
    expect(only({ ...STOP, step: 'reinstall' })?.since).toBe('The reinstall was sent 24 Dec 2026, 10:00.')
  })

  it('names an organisation without a name, and speaks Arabic to an Arabic reader', () => {
    expect(only({ ...STOP, organization: '' })?.name).toBe('An organization without a name')
    expect(only(STOP, 'ar')?.look).toBe(platformCopy('ar').stops.look.rebuilding)
  })
})
