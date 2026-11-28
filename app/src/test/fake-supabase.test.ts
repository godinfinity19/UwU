import { describe, expect, it } from 'vitest'

import { fakeClient, fakeDatabase, type FakeQuery } from './fake-supabase'

/**
 * The fake answers as postgrest-js does wherever code decides on the answer. A count is one such answer:
 * postgrest-js reads one only after it sent `Prefer: count=…`, which it sends only when the query asked for a
 * count, so a query that did not ask gets null. A fake that counted every write would keep a suite green after
 * a write that decides on its count lost the option (`run-ingest.ts`, `updateRun`).
 */

const ASKED = { count: 'exact' } as const

/** Two runs, each query on a fresh copy: a write applies. */
function runs(): ReturnType<typeof fakeClient> {
  const db = fakeDatabase()
  db.tables.runs = [
    { id: 'a', status: 'queued' },
    { id: 'b', status: 'queued' },
  ]
  return fakeClient(db, 'admin')
}

async function countOf(query: FakeQuery): Promise<unknown> {
  return ((await query) as { count: unknown }).count
}

describe('fakeClient', () => {
  it('answers a count only when the query asked for one', async () => {
    expect(await countOf(runs().from('runs').select('id'))).toBeNull()
    expect(await countOf(runs().from('runs').select('id', { ...ASKED, head: true }))).toBe(2)

    expect(await countOf(runs().from('runs').update({ status: 'running' }).eq('id', 'a'))).toBeNull()
    expect(await countOf(runs().from('runs').update({ status: 'running' }, ASKED).eq('id', 'a'))).toBe(1)
    expect(await countOf(runs().from('runs').update({ status: 'running' }, ASKED).eq('id', 'none'))).toBe(0)

    expect(await countOf(runs().from('runs').delete().eq('id', 'a'))).toBeNull()
    expect(await countOf(runs().from('runs').delete(ASKED).eq('id', 'a'))).toBe(1)

    expect(await countOf(runs().from('runs').insert({ id: 'c' }))).toBeNull()
    expect(await countOf(runs().from('runs').insert([{ id: 'c' }, { id: 'd' }], ASKED))).toBe(2)
  })

  it('reads a JSON column\'s member as text with ->>, as PostgREST hands it over, and refuses ->> before a last step', async () => {
    const db = fakeDatabase()
    db.tables.runs = [
      { id: 'a', request: { hooksOf: 'r1', written: 2 } },
      { id: 'b', request: { hooksOf: 'r2' } },
      { id: 'c', request: null },
    ]
    const client = fakeClient(db, 'admin')
    const idsOf = async (query: FakeQuery): Promise<unknown> => ((await query) as { data: { id: string }[] }).data.map((row) => row.id)
    expect(await idsOf(client.from('runs').select('id').eq('request->>hooksOf', 'r1'))).toEqual(['a'])
    expect(await idsOf(client.from('runs').select('id').eq('request->>written', '2'))).toEqual(['a'])
    expect(await idsOf(client.from('runs').select('id').eq('request->>hooksOf', 'none'))).toEqual([])
    await expect(idsOf(client.from('runs').select('id').eq('request->>hooksOf->x', 'r1'))).rejects.toThrow('last step')
  })

  it('counts the rows an upsert wrote, which leaves out the duplicates it was told to ignore', async () => {
    const both = [{ id: 'a', status: 'running' }, { id: 'c', status: 'queued' }]

    expect(await countOf(runs().from('runs').upsert(both, { onConflict: 'id' }))).toBeNull()
    expect(await countOf(runs().from('runs').upsert(both, { onConflict: 'id', ...ASKED }))).toBe(2)
    expect(await countOf(runs().from('runs').upsert(both, { onConflict: 'id', ignoreDuplicates: true, ...ASKED }))).toBe(1)
  })
})
