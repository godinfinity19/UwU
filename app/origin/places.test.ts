import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { openPlaces, type Place, type Share } from './places'

const WAIT_MS = 20_000
const KEEP_MS = 15_000

/** Two at once and three in line for all, one at once and two in line for each. */
const ALL: Share = { of: 'all', places: 2, line: 3 }
const own = (name: string): Share[] => [ALL, { of: name, places: 1, line: 2 }]

let places: ReturnType<typeof openPlaces>
const told: string[] = []

/** Somebody asks; what becomes of them is told under their name. */
function come(name: string, shares: readonly Share[] = own(name)): Place {
  const place = places.ask(shares)
  void place.comes.then((isTheirs) => told.push(`${name} ${isTheirs ? 'in' : 'away'}`))
  return place
}
/** What was told since it was last asked. */
async function news(): Promise<string[]> {
  await vi.advanceTimersByTimeAsync(0)
  return told.splice(0)
}

beforeEach(() => {
  vi.useFakeTimers()
  places = openPlaces({ waitMs: WAIT_MS })
  told.length = 0
})
afterEach(() => void vi.useRealTimers())

describe('places', () => {
  it('are taken as people come, and then in the order they came', async () => {
    const a = come('a')
    const b = come('b')
    come('c')
    come('d')
    expect(await news()).toEqual(['a in', 'b in'])
    b.leave()
    expect(await news()).toEqual(['c in'])
    a.leave()
    expect(await news()).toEqual(['d in'])
  })

  it('are never all one person’s: whoever fills their share waits behind themselves alone', async () => {
    const first = come('a')
    come('a')
    come('a')
    const b = come('b')
    expect(await news()).toEqual(['a in', 'b in'])
    b.leave()
    come('c')
    expect(await news()).toEqual(['c in'])
    first.leave()
    expect(await news()).toEqual(['a in'])
  })

  it('go to everyone who has room again when one is given back, not to the first alone', async () => {
    const shared = { of: 'a network', places: 1, line: 3 }
    const wide = (...rest: Share[]): Share[] => [{ of: 'all', places: 3, line: 9 }, ...rest]
    const one = { of: 'one', places: 1, line: 3 }
    const both = come('both', wide(shared, one))
    come('of the network', wide(shared))
    come('of the one', wide(one))
    expect(await news()).toEqual(['both in'])
    both.leave()
    expect(await news()).toEqual(['of the network in', 'of the one in'])
  })

  it('turn away whoever finds the line full, or their own share of it', async () => {
    for (const name of ['a', 'a', 'a', 'a']) come(name)
    expect(await news()).toEqual(['a in', 'a away'])
    for (const name of ['b', 'b', 'c']) come(name)
    expect(await news()).toEqual(['b in', 'c away'])
  })

  it('turn away whoever has waited long enough, and nobody sooner', async () => {
    come('a')
    come('a')
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1)
    expect(await news()).toEqual(['a in'])
    await vi.advanceTimersByTimeAsync(1)
    expect(await news()).toEqual(['a away'])
  })

  it('are kept by whoever waited long for one', async () => {
    const [first, second] = [come('a'), come('a')]
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1)
    first.leave()
    come('a')
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1)
    expect(await news()).toEqual(['a in', 'a in'])
    second.leave()
    expect(await news()).toEqual(['a in'])
  })

  it('are given back by themselves once their time is over, counted from when it was begun', async () => {
    const slow = come('a')
    come('a')
    await vi.advanceTimersByTimeAsync(WAIT_MS - KEEP_MS)
    slow.keepFor(KEEP_MS - 1)
    await vi.advanceTimersByTimeAsync(KEEP_MS - 2)
    expect(await news()).toEqual(['a in'])
    await vi.advanceTimersByTimeAsync(1)
    expect(await news()).toEqual(['a in'])
    slow.leave()
    come('a')
    expect(await news()).toEqual([])
  })

  it('are theirs for the time that was said last, and whoever is out of it hears so', async () => {
    const [first, second] = [come('a'), come('a')]
    const over: string[] = []
    first.keepFor(1_000, () => over.push('first'))
    first.keepFor(2_000, () => over.push('first, later'))
    await vi.advanceTimersByTimeAsync(1_999)
    expect([await news(), over]).toEqual([['a in'], []])
    await vi.advanceTimersByTimeAsync(1)
    expect([await news(), over]).toEqual([['a in'], ['first, later']])
    second.keepFor(1_000, () => over.push('second'))
    second.leave()
    await vi.advanceTimersByTimeAsync(1_000)
    expect(over).toEqual(['first, later'])
  })
})

describe('the line', () => {
  it('is not left sooner by whoever has no place to keep yet', async () => {
    const [a, waiting] = [come('a'), come('a')]
    waiting.keepFor(1)
    await vi.advanceTimersByTimeAsync(WAIT_MS - 1)
    expect(await news()).toEqual(['a in'])
    a.leave()
    expect(await news()).toEqual(['a in'])
  })

  it('is left by whoever stops waiting, and has room again', async () => {
    const [a, waiting] = [come('a'), come('a')]
    come('a')
    waiting.leave()
    come('a')
    expect(await news()).toEqual(['a in', 'a away'])
    a.leave()
    expect(await news()).toEqual(['a in'])
  })
})
