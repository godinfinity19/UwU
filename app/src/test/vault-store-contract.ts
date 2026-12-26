import { describe, expect, it } from 'vitest'

import { forgetAnswer } from '@/lib/vault-functions/forget'
import { invokeFunction, RESERVATION_MS, type Caller, type VaultDeps } from '@/lib/vault-functions/invoke'
import { KEPT_ANSWER_MS, type ExecuteOutcome } from '@/lib/vault-functions/ledger'
import { resolveInvocation } from '@/lib/vault-functions/resolve'
import type { VaultStore } from '@/lib/vault-functions/store'

import { ANALYZE, call, DONE } from './vault-world'

/**
 * ── What every store of the ledger does, the memory one and Postgres alike ──
 *
 * One consumer with one grant of 6 units on a function that costs 2.
 */

export type Rig = {
  readonly store: VaultStore
  readonly caller: Extract<Caller, { kind: 'consumer' }>
  readonly revoke: () => Promise<void>
  /** as if that much time had passed for the calls already made */
  readonly age: (ms: number) => Promise<void>
}

type On = Rig & { readonly deps: VaultDeps; readonly ran: number; behave: () => Promise<ExecuteOutcome> }

function on(rig: Rig): On {
  const made = {
    ...rig,
    ran: 0,
    behave: async (): Promise<ExecuteOutcome> => DONE,
    deps: {
      store: rig.store,
      functions: [ANALYZE],
      executor: { execute: () => ((made.ran += 1), made.behave()) },
    },
  }
  return made
}

const ask = (rig: On, requestId: string, excerpt?: string) => invokeFunction(rig.deps, rig.caller, call(requestId, excerpt))
const addressOf = ({ caller }: Rig, requestId: string) => ({ org: caller.org, consumer: caller.consumer, requestId })

export function storeContract(name: string, make: () => Promise<Rig>): void {
  describe(`${name}: the store of the ledger`, () => {
    it('a repeated request: one run, one charge, the same answer', async () => {
      const rig = on(await make())
      const first = await ask(rig, 'request-1')
      expect(first).toEqual({ ok: true, output: { label: 'calm' }, charged: 2, replayed: false })
      expect(await ask(rig, 'request-1')).toEqual({ ...first, replayed: true })
      expect(await ask(rig, 'request-1', 'another body')).toEqual({ ok: false, why: 'conflict' })
      expect(rig.ran).toBe(1)
    })

    it('two calls racing for the last unit: one runs and one is refused', async () => {
      const rig = on(await make())
      await ask(rig, 'request-1')
      await ask(rig, 'request-2')
      const both = await Promise.all([ask(rig, 'request-3'), ask(rig, 'request-4')])
      expect(both.map((answer) => (answer.ok ? 'ok' : answer.why)).sort()).toEqual(['ok', 'quota'])
      expect(rig.ran).toBe(3)
    })

    it('two asks of one request at once: it runs once, and the other is told so', async () => {
      const rig = on(await make())
      let answer = () => {}
      const waiting = new Promise<ExecuteOutcome>((resolve) => (answer = () => resolve(DONE)))
      // the run lasts until the other ask was answered: left to end by itself it may be over before the other arrives
      rig.behave = async () => (rig.ran === 1 ? waiting : DONE)
      const both = [ask(rig, 'request-1'), ask(rig, 'request-1')]
      expect(await Promise.race(both)).toEqual({ ok: false, why: 'in-progress' })
      answer()
      expect((await Promise.all(both)).filter(({ ok }) => ok)).toHaveLength(1)
      expect(rig.ran).toBe(1)
    })

    it('a released call holds nothing, and stays released', async () => {
      const rig = on(await make())
      rig.behave = async () => ({ kind: 'failed' })
      for (const id of ['request-1', 'request-2', 'request-3', 'request-4']) expect(await ask(rig, id)).toEqual({ ok: false, why: 'failed' })
      expect(await ask(rig, 'request-1')).toEqual({ ok: false, why: 'failed' })
      expect(rig.ran).toBe(4)
    })

    it('an answer that arrives after the reconciler released the call changes nothing', async () => {
      const rig = on(await make())
      let answer: (outcome: ExecuteOutcome) => void = () => {}
      const waiting = new Promise<ExecuteOutcome>((resolve) => (answer = resolve))
      let started = () => {}
      const running = new Promise<void>((resolve) => (started = resolve))
      rig.behave = () => (started(), waiting)
      const late = ask(rig, 'request-1')
      await running
      await rig.age(RESERVATION_MS)
      expect(await resolveInvocation(rig.deps, addressOf(rig, 'request-1'), { kind: 'not-done' }, 'reconciler')).toEqual({ ok: true })
      answer(DONE)
      expect(await late).toEqual({ ok: false, why: 'failed' })
      expect(await ask(rig, 'request-1')).toEqual({ ok: false, why: 'failed' })
    })

    it('an unknown outcome holds its units until somebody says what happened', async () => {
      const rig = on(await make())
      rig.behave = async () => ({ kind: 'unknown' })
      expect(await ask(rig, 'request-1')).toEqual({ ok: false, why: 'unresolved' })
      expect(await resolveInvocation(rig.deps, addressOf(rig, 'request-1'), { kind: 'done', output: { label: 'late' } }, 'operator-1')).toEqual({ ok: true })
      expect(await ask(rig, 'request-1')).toEqual({ ok: true, output: { label: 'late' }, charged: 2, replayed: true })
    })

    it('a person’s word that it ran charges it, with no answer to read', async () => {
      const rig = on(await make())
      rig.behave = async () => ({ kind: 'unknown' })
      await ask(rig, 'request-1')
      expect(await resolveInvocation(rig.deps, addressOf(rig, 'request-1'), { kind: 'ran' }, 'operator-1')).toEqual({ ok: true })
      expect(await ask(rig, 'request-1')).toEqual({ ok: false, why: 'forgotten' })
      await ask(rig, 'request-2')
      await ask(rig, 'request-3')
      expect(await ask(rig, 'request-4')).toEqual({ ok: false, why: 'quota' })
    })

    it('a kept answer is emptied after its days and the call stays charged', async () => {
      const rig = on(await make())
      await ask(rig, 'request-1')
      expect(await forgetAnswer(rig.deps, addressOf(rig, 'request-1'))).toBe(false)
      await rig.age(KEPT_ANSWER_MS)
      expect(await forgetAnswer(rig.deps, addressOf(rig, 'request-1'))).toBe(true)
      expect(await ask(rig, 'request-1')).toEqual({ ok: false, why: 'forgotten' })
      await ask(rig, 'request-2')
      await ask(rig, 'request-3')
      expect(await ask(rig, 'request-4')).toEqual({ ok: false, why: 'quota' })
    })

    it('revocation ends the right, and the record is not read to whoever lost it', async () => {
      const rig = on(await make())
      await ask(rig, 'request-1')
      await rig.revoke()
      expect(await ask(rig, 'request-1')).toEqual({ ok: false, why: 'revoked' })
      expect(await ask(rig, 'request-2')).toEqual({ ok: false, why: 'revoked' })
    })
  })
}
