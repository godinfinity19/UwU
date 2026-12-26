import { describe, expect, it, vi } from 'vitest'

import { createStatusCache, type Codec } from './cache'
import type { Found, StatusStore } from './port'

const ORG = '11111111-1111-4111-8111-111111111111'
const OTHER = '99999999-9999-4999-8999-999999999999'
const owner = { orgId: ORG, role: 'owner' }

type Memory = StatusStore & { kept: Map<string, string>; lives: number[]; isDown: boolean }

function memory(): Memory {
  const made: Memory = {
    kept: new Map(),
    lives: [],
    isDown: false,
    async get(key): Promise<Found> {
      if (made.isDown) return { state: 'down' }
      const value = made.kept.get(key)
      return value === undefined ? { state: 'miss' } : { state: 'hit', value }
    },
    async put(key, value, lifeMs) {
      if (made.isDown) return false
      made.kept.set(key, value)
      made.lives.push(lifeMs)
      return true
    },
    close() {},
  }
  return made
}

/** Texts as they are; 'do not keep' is never kept, and 'broken' cannot be read back. */
const codec: Codec<string> = {
  encode: (value) => (value === 'do not keep' ? null : value),
  decode: (text) => (text === 'broken' ? null : text),
}

/** A read that answers when told to. */
function held() {
  let answer: (value: string) => void = () => {}
  let fail: (error: Error) => void = () => {}
  const promise = new Promise<string>((done, refuse) => {
    answer = done
    fail = refuse
  })
  return { read: () => promise, answer, fail }
}

/** Lets what nobody waits for come to its end: a value is kept only after its asker has it. */
const settle = () => new Promise((done) => setImmediate(done))

function setup(options: { fallbacks?: number; random?: () => number } = {}) {
  const store = memory()
  const cache = createStatusCache({
    store,
    lifeMs: 15_000,
    jitterMs: 5_000,
    fallbacksAtOnce: options.fallbacks ?? 8,
    random: options.random,
  })
  let reads = 0
  const counting = (value: string) => async () => {
    reads += 1
    return value
  }
  return { store, cache, counting, reads: () => reads }
}

describe('the status cache', () => {
  it('reads a cold one from the database, then answers from what it kept', async () => {
    const { cache, counting, reads, store } = setup()
    expect(await cache.remember(owner, codec, counting('first'))).toBe('first')
    await settle()
    expect(await cache.remember(owner, codec, counting('second'))).toBe('first')
    expect(reads()).toBe(1)
    expect([...store.kept.keys()]).toEqual([expect.stringMatching(new RegExp(`^uwu:s2:${ORG}:owner:`))])
  })

  it('reads again when what was kept is lost', async () => {
    const { cache, counting, store } = setup()
    await cache.remember(owner, codec, counting('first'))
    await settle()
    store.kept.clear()
    expect(await cache.remember(owner, codec, counting('second'))).toBe('second')
  })

  it('never answers one organization or role with another’s', async () => {
    const { cache, counting } = setup()
    await cache.remember(owner, codec, counting('mine'))
    await settle()
    expect(await cache.remember({ orgId: OTHER, role: 'owner' }, codec, counting('theirs'))).toBe('theirs')
    expect(await cache.remember({ orgId: ORG, role: 'viewer' }, codec, counting('a viewer’s'))).toBe('a viewer’s')
  })

  it('forgets an organization once it is written to, and that one alone', async () => {
    const { cache, counting } = setup()
    const other = { orgId: OTHER, role: 'owner' }
    await cache.remember(owner, codec, counting('old'))
    await cache.remember(other, codec, counting('theirs'))
    await settle()
    cache.drop([ORG.toUpperCase()])
    expect(await cache.remember(owner, codec, counting('new'))).toBe('new')
    expect(await cache.remember(other, codec, counting('reread'))).toBe('theirs')
  })

  it('forgets every organization when a write cannot say whose it was', async () => {
    const { cache, counting } = setup()
    await cache.remember(owner, codec, counting('old'))
    await settle()
    cache.drop('all')
    expect(await cache.remember(owner, codec, counting('new'))).toBe('new')
  })

  it('never serves a value read before a write that landed while it was being read', async () => {
    const { cache, counting } = setup()
    const slow = held()
    const before = cache.remember(owner, codec, slow.read)
    await settle()
    cache.drop([ORG])
    const after = cache.remember(owner, codec, counting('new'))
    slow.answer('old')
    expect(await before).toBe('old')
    expect(await after).toBe('new')
    await settle()
    expect(await cache.remember(owner, codec, counting('newer'))).toBe('new')
  })

  it('asks the database once for many who ask at once', async () => {
    const { cache } = setup()
    const slow = held()
    let reads = 0
    const read = () => {
      reads += 1
      return slow.read()
    }
    const asks = [1, 2, 3].map(() => cache.remember(owner, codec, read))
    await settle()
    slow.answer('one')
    expect(await Promise.all(asks)).toEqual(['one', 'one', 'one'])
    expect(reads).toBe(1)
  })

  it('shares no answer that must not be kept: each who waited reads for itself', async () => {
    const { cache, counting, store } = setup()
    const slow = held()
    const first = cache.remember(owner, codec, slow.read)
    const second = cache.remember(owner, codec, counting('own'))
    await settle()
    slow.answer('do not keep')
    expect(await first).toBe('do not keep')
    expect(await second).toBe('own')
    expect(store.kept.size).toBe(0)
  })

  it('shares no failure either', async () => {
    const { cache, counting } = setup()
    const slow = held()
    const first = cache.remember(owner, codec, slow.read)
    const second = cache.remember(owner, codec, counting('own'))
    await settle()
    slow.fail(new Error('their session ran out'))
    await expect(first).rejects.toThrow('their session')
    expect(await second).toBe('own')
  })

  it('reads the database for a kept value it cannot read back', async () => {
    const { cache, counting, store } = setup()
    await cache.remember(owner, codec, counting('broken'))
    await settle()
    expect(store.kept.size).toBe(1)
    expect(await cache.remember(owner, codec, counting('sound'))).toBe('sound')
  })

  it('keeps for a short life with jitter', async () => {
    let next = 0
    const { cache, counting, store } = setup({ random: () => next })
    await cache.remember(owner, codec, counting('a'))
    await settle()
    next = 0.999
    cache.drop('all')
    await cache.remember(owner, codec, counting('b'))
    await settle()
    expect(store.lives).toEqual([15_000, 19_995])
  })

  it('answers from the database with the store down, so many at once and no more, and never an error', async () => {
    const { cache, store } = setup({ fallbacks: 2 })
    store.isDown = true
    const put = vi.spyOn(store, 'put')
    const reads = [held(), held(), held(), held()]
    let started = 0
    const asks = reads.map((one, i) =>
      cache.remember({ orgId: ORG, role: `role-${i}` }, codec, () => {
        started += 1
        return one.read()
      }),
    )
    await settle()
    expect(started).toBe(2)
    reads[0]?.answer('0')
    await settle()
    expect(started).toBe(3)
    reads[1]?.fail(new Error('database'))
    await expect(asks[1]).rejects.toThrow('database')
    await settle()
    expect(started).toBe(4)
    reads[2]?.answer('2')
    reads[3]?.answer('3')
    expect(await Promise.all([asks[0], asks[2], asks[3]])).toEqual(['0', '2', '3'])
    await settle()
    expect(put).not.toHaveBeenCalled()
  })

  it('lets nobody who arrives later take the turn of one who was waiting', async () => {
    const { cache, store } = setup({ fallbacks: 1 })
    store.isDown = true
    const reads = [held(), held(), held()]
    const started: number[] = []
    const ask = (i: number) =>
      cache.remember({ orgId: ORG, role: `role-${i}` }, codec, () => {
        started.push(i)
        return (reads[i] as ReturnType<typeof held>).read()
      })
    const first = ask(0)
    const second = ask(1)
    await settle()
    reads[0]?.answer('0')
    await settle()
    const third = ask(2)
    await settle()
    expect(started).toEqual([0, 1])
    reads[1]?.answer('1')
    await settle()
    reads[2]?.answer('2')
    expect(await Promise.all([first, second, third])).toEqual(['0', '1', '2'])
  })

  it('hands over what it read before it asks whether that may be kept, and keeps it only then', async () => {
    const { cache, counting, store } = setup()
    const check = held()
    const mayKeep = async () => (await check.read()) === 'yes'
    expect(await cache.remember(owner, codec, counting('mine'), { mayKeep })).toBe('mine')
    await settle()
    expect(store.kept.size).toBe(0)
    check.answer('yes')
    await settle()
    expect([...store.kept.values()]).toEqual(['mine'])
  })

  it('reads once for one who asks between the reading and the keeping, who has it once it may be shared', async () => {
    const { cache, counting, reads } = setup()
    const check = held()
    const mayKeep = async () => (await check.read()) === 'yes'
    await cache.remember(owner, codec, counting('one'), { mayKeep })
    await settle()
    let joined = ''
    const second = cache.remember(owner, codec, counting('two')).then((value) => (joined = value))
    await settle()
    expect(joined).toBe('')
    check.answer('yes')
    expect(await second).toBe('one')
    expect(reads()).toBe(1)
  })

  it.each([
    ['may not be kept', async () => false],
    ['nobody could say of whether it may be kept', () => Promise.reject(new Error('the database is away'))],
  ])('neither keeps nor shares a value that %s, and its asker has it all the same', async (_what, mayKeep) => {
    const { cache, counting, store } = setup()
    const slow = held()
    const first = cache.remember(owner, codec, slow.read, { mayKeep })
    const second = cache.remember(owner, codec, counting('own'), { mayKeep })
    await settle()
    slow.answer('theirs')
    expect(await first).toBe('theirs')
    expect(await second).toBe('own')
    await settle()
    expect(store.kept.size).toBe(0)
  })

  it('asks nothing about a value its codec refuses, and counts one that cannot be encoded as trouble', async () => {
    const { cache, counting, store } = setup()
    let asked = 0
    const mayKeep = async () => {
      asked += 1
      return true
    }
    await cache.remember(owner, codec, counting('do not keep'), { mayKeep })
    await settle()
    expect(asked).toBe(0)
    const throwing: Codec<string> = {
      ...codec,
      encode: () => {
        throw new Error('it holds an address')
      },
    }
    expect(await cache.remember(owner, throwing, counting('b'), { mayKeep })).toBe('b')
    await settle()
    expect(store.kept.size).toBe(0)
    const line = cache.report()
    expect(line).toMatch(/ troubles=1 \(what was read could not be kept\)$/)
    expect(line).not.toContain('address')
  })

  it('tells everyone it could not help that it could not, and nobody it could', async () => {
    const { cache, counting, store } = setup()
    const heard: string[] = []
    const hearing = (who: string) => ({ onDown: () => heard.push(who) })
    await cache.remember(owner, codec, counting('a'), hearing('miss'))
    await settle()
    await cache.remember(owner, codec, counting('b'), hearing('hit'))
    store.isDown = true
    const slow = held()
    const first = cache.remember(owner, codec, slow.read, hearing('first'))
    const joined = cache.remember(owner, codec, slow.read, hearing('joined'))
    await settle()
    slow.answer('c')
    await Promise.all([first, joined])
    expect(heard.sort()).toEqual(['first', 'joined'])
  })

  it('counts what happened, without a key or a value, and starts over once told', async () => {
    const { cache, counting } = setup()
    expect(cache.report()).toBeNull()
    await cache.remember(owner, codec, counting('secret-looking'))
    await settle()
    await cache.remember(owner, codec, counting('x'))
    cache.drop([ORG])
    cache.trouble('no answer in time')
    const line = cache.report()
    expect(line).toBe('[status-cache] hits=1 misses=1 joined=0 down=0 kept=1 drops=1 troubles=1 (no answer in time)')
    expect(line).not.toContain(ORG)
    expect(cache.report()).toBeNull()
  })
})
