import { describe, expect, it, vi } from 'vitest'

import { ANALYZE, call, CONSUMER, GRANT, world } from '@/test/vault-world'
import { releasableFunctions } from './functions'
import { invokeFunction, RESERVATION_MS } from './invoke'
import { KEPT_ANSWER_MS, type Address, type VaultFunction } from './ledger'
import { reconcileCalls, type DueCalls } from './reconcile'

/**
 * The minute's reconciler (`MASTER-PLAN.md` §8): a call nobody answered is released only when it can have done nothing
 * outside; any other waits for a person and is told once. A kept answer is emptied after its days.
 */

const SEND: VaultFunction = { ...ANALYZE, id: 'vault://media/send', effects: 'outside' }
const at = (requestId: string): Address => ({ org: 'org-a', consumer: 'node-1', requestId })

async function left(functions: readonly VaultFunction[] = [ANALYZE, SEND]) {
  const on = world([{ ...GRANT, budgetUnits: 100, expiresAt: 10 * KEPT_ANSWER_MS }, { ...GRANT, id: 'grant-2', fn: SEND.id, expiresAt: 10 * KEPT_ANSWER_MS }], functions)
  on.behave = async () => ({ kind: 'unknown' })
  await invokeFunction(on.deps, CONSUMER, call('analyze-1'))
  await invokeFunction(on.deps, CONSUMER, { ...(call('send-0001') as object), fn: SEND.id })
  return on
}

function due(over: Partial<DueCalls> = {}): DueCalls {
  return {
    releasable: async () => [at('analyze-1')],
    running: async () => [],
    tellWaiting: async () => [],
    forgettable: async () => [],
    ...over,
  }
}

const stateOf = (on: Awaited<ReturnType<typeof left>>, requestId: string) => on.store.invocations().find((one) => one.requestId === requestId)

describe('the reconciler', () => {
  it('releases an overdue call of a function that can have done nothing, and says who did', async () => {
    const on = await left()
    on.clock += RESERVATION_MS
    const done = await reconcileCalls(on.deps, due(), releasableFunctions([ANALYZE, SEND]))
    expect(done).toMatchObject({ released: 1, failed: 0 })
    expect(stateOf(on, 'analyze-1')).toMatchObject({ state: 'released', why: 'failed', resolvedBy: 'reconciler' })
    expect(stateOf(on, 'send-0001')).toMatchObject({ state: 'unresolved' })
  })

  it('never releases a call that can have done something, however old, and tells of it', async () => {
    const on = await left()
    on.clock += KEPT_ANSWER_MS
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const asked: (readonly string[])[] = []
    const done = await reconcileCalls(
      on.deps,
      due({ releasable: async () => [], tellWaiting: async (ids) => (asked.push(ids), [{ ...at('send-0001'), fn: SEND.id }]) }),
      releasableFunctions([ANALYZE, SEND]),
    )
    expect(done).toMatchObject({ released: 0, waiting: 1 })
    expect(asked).toEqual([[ANALYZE.id]])
    expect(stateOf(on, 'send-0001')).toMatchObject({ state: 'unresolved' })
    expect(warned).toHaveBeenCalledWith(expect.stringContaining('send-0001'))
    warned.mockRestore()
  })

  it('marks a running call past its end that waits for a person, so that it can be told', async () => {
    const on = world([{ ...GRANT, fn: SEND.id }], [SEND])
    let release: () => void = () => {}
    let began = () => {}
    const running = new Promise<void>((resolve) => (began = resolve))
    on.behave = () => (began(), new Promise((resolve) => (release = () => resolve({ kind: 'unknown' }))))
    const asked = invokeFunction(on.deps, CONSUMER, { ...(call('send-0001') as object), fn: SEND.id })
    await running
    const reconcile = () => reconcileCalls(on.deps, due({ releasable: async () => [], running: async () => [at('send-0001')] }), [])
    expect(await reconcile()).toMatchObject({ marked: 0 })
    on.clock += RESERVATION_MS
    expect(await reconcile()).toMatchObject({ marked: 1 })
    expect(stateOf(on, 'send-0001')).toMatchObject({ state: 'unresolved' })
    release()
    await asked
  })

  it('empties the answers past their days', async () => {
    const on = world([{ ...GRANT, expiresAt: 10 * KEPT_ANSWER_MS }])
    await invokeFunction(on.deps, CONSUMER, call('analyze-1'))
    on.clock += KEPT_ANSWER_MS
    const done = await reconcileCalls(on.deps, due({ releasable: async () => [], forgettable: async () => [at('analyze-1')] }), [])
    expect(done).toMatchObject({ forgotten: 1 })
    expect(stateOf(on, 'analyze-1')).toMatchObject({ state: 'forgotten' })
  })

  it('goes on past a call that fails and a list that cannot be read, and counts them', async () => {
    const on = await left()
    on.clock += RESERVATION_MS
    const broken = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const transact = on.store.transact.bind(on.store)
    const store = {
      transact: <T>(address: Address, work: Parameters<typeof transact<T>>[1]) =>
        address.requestId === 'broken-1' ? Promise.reject(new Error('down')) : transact(address, work),
    }
    const done = await reconcileCalls(
      { ...on.deps, store },
      due({ releasable: async () => [at('broken-1'), at('analyze-1')], tellWaiting: async () => Promise.reject(new Error('down')) }),
      releasableFunctions([ANALYZE, SEND]),
    )
    expect(done).toMatchObject({ released: 1, failed: 2 })
    broken.mockRestore()
  })
})
