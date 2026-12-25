import { describe, expect, it, vi } from 'vitest'

import { editorFail, editorOk, type EditorAsk, type EditorError, type EditorModel } from '@/lib/editor/port'

import { vaultExecutor, VAULT_FUNCTIONS } from './functions'
import { invokeFunction, type Answer, type VaultDeps } from './invoke'
import type { ConsumerGrant } from './ledger'
import { memoryStore } from '@/test/vault-memory-store'

/** `vault://media/analyze` version 1 (`MASTER-PLAN.md` §8): numbered caption lines in, moments by line number out. */

const ID = 'vault://media/analyze'
const GRANT: ConsumerGrant = { id: 'g', org: 'org-a', consumer: 'c', fn: ID, version: 1, budgetUnits: 100, expiresAt: 10_000_000, revoked: false }
const line = (n: number, text = `line ${n}`) => ({ n, from: n * 2, to: n * 2 + 2, text })
const LINES = [line(1, 'the secret sentence'), line(2), line(3)]
const MOMENT = { first: 1, last: 2, score: 80, reason: 'a clear claim' }

function seat(answer: (ask: EditorAsk) => unknown | EditorError) {
  const asked: EditorAsk[] = []
  const model: EditorModel = {
    provider: 'gemini',
    hears: true,
    ask: async (ask) => {
      asked.push(ask)
      const said = answer(ask) as EditorError & { moments?: unknown }
      return said && typeof said === 'object' && 'kind' in said
        ? editorFail(said)
        : editorOk({ json: said, model: 'some-model', usage: { input: 1, output: 1 } })
    },
  }
  return { model, asked }
}

function run(model: EditorModel | null, input: unknown = { lines: LINES, language: 'en' }) {
  const store = memoryStore({ now: () => 1000 }, [GRANT])
  const deps: VaultDeps = { store, functions: VAULT_FUNCTIONS, executor: vaultExecutor(async () => model) }
  const answer: Promise<Answer> = invokeFunction(deps, { kind: 'consumer', org: 'org-a', consumer: 'c' }, { requestId: 'request-1', fn: ID, version: 1, input })
  return { answer, store }
}

const why = async (answer: Promise<Answer>) => {
  const said = await answer
  return said.ok ? 'ok' : said.why
}

describe('vault://media/analyze', () => {
  it('asks the seat about the lines and the language alone, and answers moments by line number', async () => {
    const { model, asked } = seat(() => ({ moments: [MOMENT] }))
    const { answer } = run(model)
    expect(await answer).toEqual({ ok: true, output: { moments: [MOMENT] }, charged: 1, replayed: false })
    const [ask] = asked
    expect(ask?.parts).toEqual([{ kind: 'text', text: expect.stringContaining('the secret sentence') }])
    expect(JSON.stringify(ask)).not.toContain('org-a')
  })

  it('cuts a reason longer than 120 characters, which no provider’s schema holds', async () => {
    const { model } = seat(() => ({ moments: [{ ...MOMENT, reason: 'a'.repeat(500) }] }))
    const said = await run(model).answer
    expect(said.ok && (said.output as { moments: { reason: string }[] }).moments[0]?.reason).toHaveLength(120)
  })

  it.each([
    ['a line that is not there', { moments: [{ ...MOMENT, last: 9 }] }],
    ['a moment that ends before it starts', { moments: [{ ...MOMENT, first: 3, last: 2 }] }],
    ['a score past 100', { moments: [{ ...MOMENT, score: 101 }] }],
    ['no moment', { moments: [] }],
    ['four moments', { moments: [MOMENT, MOMENT, MOMENT, MOMENT] }],
    ['a member of its own', { moments: [{ ...MOMENT, host: 'x' }] }],
  ])('is a bad output, charged nothing, when the seat names %s', async (_name, output) => {
    const { model } = seat(() => output)
    const { answer, store } = run(model)
    expect(await why(answer)).toBe('bad-output')
    expect(store.invocations()[0]).toMatchObject({ state: 'released' })
  })

  it.each([
    ['unauthorized', 'failed'],
    ['billing', 'failed'],
    ['forbidden', 'failed'],
    ['limit', 'failed'],
    ['blocked', 'failed'],
    ['rejected', 'failed'],
    ['unavailable', 'unresolved'],
    ['malformed', 'bad-output'],
  ])('a seat that answers %s makes the call %s', async (kind, expected) => {
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { model } = seat(() => ({ kind, detail: 'the secret sentence', code: 'x', status: 400 }))
    expect(await why(run(model).answer)).toBe(expected)
    expect(JSON.stringify(warned.mock.calls)).not.toContain('secret sentence')
    warned.mockRestore()
  })

  it('is a certain failure while the seat is empty', async () => {
    expect(await why(run(null).answer)).toBe('failed')
  })

  it.each([
    ['more than 120 lines', { lines: Array.from({ length: 121 }, (_, i) => line(i + 1, 'x')).map((one, i) => ({ ...one, from: i, to: i + 1 })) }],
    ['a line past 200 characters', { lines: [line(1, 'x'.repeat(201))] }],
    ['more than four minutes', { lines: [line(1), { ...line(2), from: 239, to: 243 }] }],
    ['numbers out of order', { lines: [{ ...line(1), n: 2 }, { ...line(2), n: 1 }] }],
    ['times out of order', { lines: [{ ...line(1), from: 5, to: 6 }, line(2)] }],
    ['a line that ends before it starts', { lines: [{ n: 1, from: 5, to: 4, text: 'x' }] }],
    ['a control character', { lines: [line(1, 'a\u0001b')] }],
    ['anything else of the customer', { lines: LINES, title: 'My video' }],
    ['no line', { lines: [] }],
  ])('refuses an excerpt with %s before anything is reserved', async (_name, input) => {
    const { model, asked } = seat(() => ({ moments: [MOMENT] }))
    const { answer, store } = run(model, input)
    expect(await why(answer)).toBe('bad-input')
    expect(store.invocations()).toEqual([])
    expect(asked).toEqual([])
  })

  it('takes the largest excerpt allowed: 120 lines of 200 characters over four minutes', async () => {
    const lines = Array.from({ length: 120 }, (_, i) => ({ n: i + 1, from: i * 2, to: i * 2 + 2, text: 'ب'.repeat(200) }))
    const { model } = seat(() => ({ moments: [MOMENT] }))
    expect(await why(run(model, { lines, language: 'ar-EG' }).answer)).toBe('ok')
  })
})
