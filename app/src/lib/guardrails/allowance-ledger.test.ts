import { describe, expect, it } from 'vitest'

import { fakeLedgerStore } from '@/test/fake-rooms'

import { countAllowance, forgetAllowances } from './allowance-ledger'

/** The ledger an organisation's room keeps: what it counts, what it refuses, and that it empties itself. */

const NOW = Date.UTC(2026, 11, 22, 10, 0, 0)
const MINUTE = 60_000
const COVERS = { limit: 2, windowMs: 10 * MINUTE } as const
const HOOKS = { limit: 5, windowMs: 60 * MINUTE } as const

describe('the allowance ledger', () => {
  it('takes the limit, refuses the next, and opens again when the window closes', () => {
    const store = fakeLedgerStore()
    expect(countAllowance(store, 'cover', COVERS, NOW).allowed).toBe(true)
    expect(countAllowance(store, 'cover', COVERS, NOW + 9 * MINUTE).allowed).toBe(true)
    expect(countAllowance(store, 'cover', COVERS, NOW + 10 * MINUTE - 1).allowed).toBe(false)
    expect(countAllowance(store, 'cover', COVERS, NOW + 10 * MINUTE).allowed).toBe(true)
  })

  it('writes nothing for an attempt it refuses, so knocking on a spent allowance costs no write', () => {
    const store = fakeLedgerStore()
    for (let attempt = 0; attempt < 9; attempt++) countAllowance(store, 'cover', COVERS, NOW)
    expect(store.writes).toBe(2)
  })

  it('counts an attempt by the units it costs, and still lets in a smaller one that fits after refusing a larger', () => {
    const store = fakeLedgerStore()
    expect(countAllowance(store, 'hook', HOOKS, NOW, 4).allowed).toBe(true)
    expect(countAllowance(store, 'hook', HOOKS, NOW, 2).allowed).toBe(false)
    expect(countAllowance(store, 'hook', HOOKS, NOW, 1).allowed).toBe(true)
    expect(countAllowance(store, 'hook', HOOKS, NOW, 1).allowed).toBe(false)
  })

  it('forgets a window that has closed the next time anything is counted', () => {
    const store = fakeLedgerStore()
    for (let run = 0; run < 50; run++) countAllowance(store, `run-${run}`, COVERS, NOW)
    countAllowance(store, 'cover', COVERS, NOW + 10 * MINUTE)
    expect([...store.rows.values()].map((ledger) => [...(ledger as Map<string, unknown>).keys()])).toEqual([['cover']])
  })

  it('says when the last of its windows closes', () => {
    const store = fakeLedgerStore()
    expect(countAllowance(store, 'hook', HOOKS, NOW).emptyAt).toBe(NOW + 60 * MINUTE)
    expect(countAllowance(store, 'cover', COVERS, NOW).emptyAt).toBe(NOW + 60 * MINUTE)
  })

  it('empties its store once every window has closed, and not a moment before', () => {
    const store = fakeLedgerStore()
    countAllowance(store, 'hook', HOOKS, NOW)
    expect(forgetAllowances(store, NOW + 60 * MINUTE - 1)).toBe(NOW + 60 * MINUTE)
    expect(store.rows.size).toBe(1)
    expect(forgetAllowances(store, NOW + 60 * MINUTE)).toBeNull()
    expect(store.rows.size).toBe(0)
  })
})
