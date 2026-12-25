import { afterEach, describe, expect, it } from 'vitest'

import { namesAt } from './names'
import { nameServer, type Told } from './stand-in-names'

/** Longer than the second after which Node looks whose patience is over, shorter than the patience itself. */
const FAR_MS = 1_500

const PUBLIC: Told = { addresses: ['93.184.216.34'] }
const HERE: Readonly<Record<string, Told>> = {
  'four.example': { addresses: ['93.184.216.34', '93.184.216.35'] },
  'both.example': { addresses: ['2606:2800:220::1', '93.184.216.34'] },
  'six.example': { addresses: ['2606:2800:220::1'] },
  'other.example': { ...PUBLIC, alias: 'four.example' },
  'empty.example': {},
  'silent.example': 'silence',
}

const stops: (() => void)[] = []
afterEach(() => stops.splice(0).forEach((stop) => stop()))

/** A name server that says what it is told, or what is `HERE`. */
async function serve(tell = (name: string, _times: number) => HERE[name] ?? 'nobody has it') {
  const server = await nameServer(tell)
  stops.push(server.stop)
  return server
}

describe('where a name leads', () => {
  it('is every IPv4 address it has, those it has under another name as well', async () => {
    const find = namesAt(await serve())
    expect(await find('four.example')).toEqual([
      { address: '93.184.216.34', family: 4 },
      { address: '93.184.216.35', family: 4 },
    ])
    expect(await find('other.example')).toEqual([{ address: '93.184.216.34', family: 4 }])
  })

  it('is an IPv6 address only when it has no other: the container has no way out by one', async () => {
    const find = namesAt(await serve())
    expect(await find('both.example')).toEqual([{ address: '93.184.216.34', family: 4 }])
    expect(await find('six.example')).toEqual([{ address: '2606:2800:220::1', family: 6 }])
  })

  it('is this machine for the one name every machine has, and no server is asked for it', async () => {
    const server = await serve(() => PUBLIC)
    for (const host of ['localhost', 'app.localhost']) {
      expect(await namesAt(server)(host)).toEqual([{ address: '127.0.0.1', family: 4 }])
    }
    expect(server.asked).toEqual([])
  })

  it('is nowhere, with the reason, for a name nobody has, one without an address and one whose server is silent', async () => {
    for (const [host, code, times] of [
      ['nobody.example', 'ENOTFOUND', 1],
      ['empty.example', 'ENODATA', 2],
      ['silent.example', 'ETIMEOUT', 2],
    ] as const) {
      const server = await serve()
      const found = namesAt({ servers: server.servers, tryMs: 250 })(host)
      await expect(found, host).rejects.toMatchObject({ code })
      // the other family only for a name that is there, and a silent server once more: nothing is asked for nothing
      expect(server.asked, host).toHaveLength(times)
    }
  })

  it('is asked for once more when the server could not say, as the system’s own lookup does', async () => {
    const passing = await serve((_, times) => (times === 1 ? 'it could not say' : PUBLIC))
    expect(await namesAt(passing)('passing.example')).toHaveLength(1)
    const failing = await serve(() => 'it could not say')
    await expect(namesAt(failing)('failing.example')).rejects.toMatchObject({ code: 'ESERVFAIL' })
    expect([passing.asked.length, failing.asked.length]).toEqual([2, 2])
  })

  it('is waited for as long after many quick names as before any', async () => {
    const server = await serve((name) =>
      name === 'far.example' ? { ...PUBLIC, afterMs: FAR_MS } : PUBLIC,
    )
    const find = namesAt(server)
    for (let i = 0; i < 10; i++) await find(`quick-${i}.example`)
    expect(await find('far.example')).toHaveLength(1)
    // asked once: nobody lost patience with it on the way
    expect(server.asked.filter((name) => name === 'far.example')).toHaveLength(1)
  })
})
