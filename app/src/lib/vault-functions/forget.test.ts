import { describe, expect, it } from 'vitest'

import { call, CONSUMER, GRANT, world } from '@/test/vault-world'
import { forgetAnswer } from './forget'
import { invokeFunction } from './invoke'
import { KEPT_ANSWER_MS } from './ledger'

/** What was answered is kept seven days (`MASTER-PLAN.md` §8), then emptied: the call stays charged. */

const ADDRESS = { org: 'org-a', consumer: 'node-1', requestId: 'request-1' }

describe('a kept answer', () => {
  it('is read again by a repeated request until seven days have passed', async () => {
    const on = world([{ ...GRANT, expiresAt: 2 * KEPT_ANSWER_MS }])
    await invokeFunction(on.deps, CONSUMER, call('request-1'))
    on.clock += KEPT_ANSWER_MS - 1
    expect(await forgetAnswer(on.deps, ADDRESS)).toBe(false)
    expect(await invokeFunction(on.deps, CONSUMER, call('request-1'))).toMatchObject({ ok: true, replayed: true })
  })

  it('is emptied after seven days, answered forgotten and charged nothing more', async () => {
    const on = world([{ ...GRANT, expiresAt: 2 * KEPT_ANSWER_MS }])
    await invokeFunction(on.deps, CONSUMER, call('request-1'))
    on.clock += KEPT_ANSWER_MS
    expect(await forgetAnswer(on.deps, ADDRESS)).toBe(true)
    expect(await invokeFunction(on.deps, CONSUMER, call('request-1'))).toEqual({ ok: false, why: 'forgotten' })
    expect(on.asked).toHaveLength(1)
    const [kept] = on.store.invocations()
    expect(kept).toMatchObject({ state: 'forgotten', units: 2 })
    expect(kept).not.toHaveProperty('output')
    // still charged: a budget of 6 has room for two more calls of 2, not three
    expect(await invokeFunction(on.deps, CONSUMER, call('request-2'))).toMatchObject({ ok: true })
    expect(await invokeFunction(on.deps, CONSUMER, call('request-3'))).toMatchObject({ ok: true })
    expect(await invokeFunction(on.deps, CONSUMER, call('request-4'))).toEqual({ ok: false, why: 'quota' })
  })

  it('leaves a call that was released, or never made, as it is', async () => {
    const on = world([{ ...GRANT, expiresAt: 2 * KEPT_ANSWER_MS }])
    on.behave = async () => ({ kind: 'failed' })
    await invokeFunction(on.deps, CONSUMER, call('request-1'))
    on.clock += KEPT_ANSWER_MS
    expect(await forgetAnswer(on.deps, ADDRESS)).toBe(false)
    expect(await forgetAnswer(on.deps, { ...ADDRESS, requestId: 'request-9' })).toBe(false)
  })
})
