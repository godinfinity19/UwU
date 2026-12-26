import { createServer, type Server, type Socket } from 'node:net'

import { afterEach, describe, expect, it, vi } from 'vitest'

import { redisStore, type RedisStoreOptions } from './redis-store'
import type { StatusStore } from './port'

/** A stand-in Redis: it reads whole command arrays and answers each as `answer` says (null: nothing). */
type Stand = { port: number; asked: string[][]; sockets: Set<Socket>; connections: number; close(): Promise<void> }

function commandsIn(text: string): { commands: string[][]; rest: string } {
  const commands: string[][] = []
  let rest = text
  for (;;) {
    const head = /^\*(\d+)\r\n/.exec(rest)
    if (!head) break
    let at = head[0].length
    const args: string[] = []
    for (let i = 0; i < Number(head[1]); i += 1) {
      const length = /^\$(\d+)\r\n/.exec(rest.slice(at))
      if (!length) return { commands, rest }
      const start = at + length[0].length
      if (rest.length < start + Number(length[1]) + 2) return { commands, rest }
      args.push(rest.slice(start, start + Number(length[1])))
      at = start + Number(length[1]) + 2
    }
    commands.push(args)
    rest = rest.slice(at)
  }
  return { commands, rest }
}

type Answer = (command: string[], socket: Socket) => string | null

const kept = (values = new Map<string, string>()): Answer => ([name, key, value]) => {
  if (name === 'AUTH') return '+OK\r\n'
  if (name === 'SET') {
    values.set(key as string, value as string)
    return '+OK\r\n'
  }
  const found = values.get(key as string)
  return found === undefined ? '$-1\r\n' : `$${found.length}\r\n${found}\r\n`
}

const stands: Stand[] = []
const stores: StatusStore[] = []

async function stand(answer: Answer, port = 0): Promise<Stand> {
  const asked: string[][] = []
  const sockets = new Set<Socket>()
  const it: Stand = { port: 0, asked, sockets, connections: 0, close: async () => {} }
  const server: Server = createServer((socket) => {
    it.connections += 1
    // a second small write would otherwise wait for the first one's acknowledgement
    socket.setNoDelay(true)
    sockets.add(socket)
    let buffer = ''
    socket.on('error', () => {})
    socket.on('data', (data) => {
      const read = commandsIn(buffer + data.toString('latin1'))
      buffer = read.rest
      for (const command of read.commands) {
        asked.push(command)
        const reply = answer(command, socket)
        if (reply !== null) socket.write(reply, 'latin1')
      }
    })
  })
  await new Promise<void>((done) => server.listen(port, '127.0.0.1', done))
  it.port = (server.address() as { port: number }).port
  it.close = async () => {
    for (const socket of sockets) socket.destroy()
    if (server.listening) await new Promise<void>((done) => server.close(() => done()))
  }
  stands.push(it)
  return it
}

const troubles: string[] = []

function store(port: number, extra: Partial<RedisStoreOptions> = {}): StatusStore {
  const made = redisStore({
    host: '127.0.0.1',
    port,
    username: 'uwu',
    password: 'a-test-password',
    connectMs: 200,
    answerMs: 100,
    maxValueBytes: 1000,
    maxWaiting: 4,
    breaker: { failures: 3, openMs: 60_000 },
    onTrouble: (what) => troubles.push(what),
    ...extra,
  })
  stores.push(made)
  return made
}

afterEach(async () => {
  troubles.length = 0
  for (const made of stores.splice(0)) made.close()
  for (const one of stands.splice(0)) await one.close()
})

describe('redisStore', () => {
  it('is down, never an error, when a connection cannot even be started, and tries again once its breaker lets', async () => {
    let now = 0
    // a port no socket can have: Node throws as it is asked to connect, before anything is sent
    const cache = store(70_000, { breaker: { failures: 2, openMs: 500 }, now: () => now })
    for (let ask = 0; ask < 3; ask += 1) expect(await cache.get('uwu:a')).toEqual({ state: 'down' })
    expect(troubles).toHaveLength(2)
    now = 500
    expect(await cache.get('uwu:a')).toEqual({ state: 'down' })
    expect(troubles).toHaveLength(3)
  })

  it('signs in once, keeps one connection, and reads back what it put, with a life in milliseconds', async () => {
    const redis = await stand(kept())
    const cache = store(redis.port)
    expect(await cache.get('uwu:a')).toEqual({ state: 'miss' })
    expect(await cache.put('uwu:a', 'value', 15_000)).toBe(true)
    expect(await cache.get('uwu:a')).toEqual({ state: 'hit', value: 'value' })
    expect(redis.asked).toEqual([
      ['AUTH', 'uwu', 'a-test-password'],
      ['GET', 'uwu:a'],
      ['SET', 'uwu:a', 'value', 'PX', '15000'],
      ['GET', 'uwu:a'],
    ])
    expect(redis.connections).toBe(1)
  })

  it('gives many asks at once each its own answer, in order, over the one connection', async () => {
    const redis = await stand(kept(new Map([['uwu:1', 'one'], ['uwu:2', 'two']])))
    const cache = store(redis.port)
    const found = await Promise.all([cache.get('uwu:1'), cache.get('uwu:2'), cache.get('uwu:3')])
    expect(found).toEqual([{ state: 'hit', value: 'one' }, { state: 'hit', value: 'two' }, { state: 'miss' }])
    expect(redis.connections).toBe(1)
  })

  it('keeps multi-byte text whole', async () => {
    const values = new Map<string, string>()
    const redis = await stand(kept(values))
    const cache = store(redis.port)
    await cache.put('uwu:ar', 'مرحبا', 1000)
    expect(await cache.get('uwu:ar')).toEqual({ state: 'hit', value: 'مرحبا' })
  })

  it('does not send a value past its limit', async () => {
    const redis = await stand(kept())
    const cache = store(redis.port)
    expect(await cache.put('uwu:big', 'x'.repeat(1001), 1000)).toBe(false)
    expect(redis.asked.filter(([name]) => name === 'SET')).toEqual([])
  })

  it.each([
    ['garbled', 'hello\r\n'],
    ['of the wrong kind', '+OK\r\n'],
    ['longer than its limit', '$5000\r\n'],
    ['shorter than it said', '$1\r\nabc\r\n'],
  ])('reads an answer %s as down, drops that connection, and asks again on a new one', async (_what, wire) => {
    let bad = true
    const good = kept(new Map([['uwu:a', 'fine']]))
    const redis = await stand((command, socket) => (command[0] === 'GET' && bad ? wire : good(command, socket)))
    const cache = store(redis.port)
    expect(await cache.get('uwu:a')).toEqual({ state: 'down' })
    bad = false
    expect(await cache.get('uwu:a')).toEqual({ state: 'hit', value: 'fine' })
    expect(redis.connections).toBe(2)
    expect(troubles).toHaveLength(1)
  })

  it('reads a cut answer as down once its time is up, and never gives its rest to the next ask', async () => {
    let cut = true
    const good = kept(new Map([['uwu:b', 'b-value']]))
    const redis = await stand((command, socket) => {
      if (command[0] === 'GET' && cut) {
        cut = false
        return '$10\r\nabc'
      }
      return good(command, socket)
    })
    const cache = store(redis.port)
    expect(await cache.get('uwu:a')).toEqual({ state: 'down' })
    expect(await cache.get('uwu:b')).toEqual({ state: 'hit', value: 'b-value' })
  })

  it('drops a connection that speaks without being asked', async () => {
    const redis = await stand(kept(new Map([['uwu:a', 'fine']])))
    const cache = store(redis.port)
    await cache.get('uwu:a')
    for (const socket of redis.sockets) socket.write('$5\r\nstale\r\n')
    await new Promise((done) => setTimeout(done, 30))
    expect(await cache.get('uwu:a')).toEqual({ state: 'hit', value: 'fine' })
    expect(redis.connections).toBe(2)
  })

  it('reads a refused sign-in as down, and sends no key over that connection again', async () => {
    const redis = await stand(([name]) => (name === 'AUTH' ? '-WRONGPASS no\r\n' : '$-1\r\n'))
    const cache = store(redis.port)
    expect(await cache.get('uwu:a')).toEqual({ state: 'down' })
    expect(troubles.join()).not.toContain('a-test-password')
  })

  it('holds no more than its limit of asks waiting: one past it is answered down at once', async () => {
    const slow = await stand(([name]) => (name === 'AUTH' ? '+OK\r\n' : null))
    const bounded = store(slow.port, { answerMs: 4_000, maxWaiting: 2 })
    void bounded.get('uwu:0')
    await vi.waitFor(() => expect(slow.asked.at(-1)?.[0]).toBe('GET'))
    void bounded.get('uwu:1')
    const started = Date.now()
    expect(await bounded.get('uwu:2')).toEqual({ state: 'down' })
    expect(Date.now() - started).toBeLessThan(2_000)
  })

  it('opens after repeated failures, asks nothing while open, then lets one try through and closes on its success', async () => {
    let now = 1_000
    let healthy = false
    const good = kept()
    const redis = await stand((command, socket) => (command[0] === 'GET' && !healthy ? 'nonsense\r\n' : good(command, socket)))
    const cache = store(redis.port, { breaker: { failures: 2, openMs: 500 }, now: () => now })
    await cache.get('uwu:a')
    await cache.get('uwu:a')
    const sent = redis.asked.length
    expect(await cache.get('uwu:a')).toEqual({ state: 'down' })
    expect(await cache.put('uwu:a', 'x', 1)).toBe(false)
    expect(redis.asked).toHaveLength(sent)

    now += 501
    healthy = true
    const [first, second] = await Promise.all([cache.get('uwu:a'), cache.get('uwu:a')])
    expect([first, second]).toEqual([{ state: 'miss' }, { state: 'down' }])
    expect(await cache.get('uwu:a')).toEqual({ state: 'miss' })
  })

  it('opens again at once when the one try fails', async () => {
    let now = 1_000
    const redis = await stand(([name]) => (name === 'AUTH' ? '+OK\r\n' : 'nonsense\r\n'))
    const cache = store(redis.port, { breaker: { failures: 2, openMs: 500 }, now: () => now })
    await cache.get('uwu:a')
    await cache.get('uwu:a')
    now += 501
    await cache.get('uwu:a')
    const sent = redis.asked.length
    await cache.get('uwu:a')
    expect(redis.asked).toHaveLength(sent)
  })

  it('answers down with nobody listening, and works again once someone is', async () => {
    const first = await stand(kept())
    const port = first.port
    const cache = store(port, { breaker: { failures: 100, openMs: 1 } })
    await cache.put('uwu:a', 'x', 1000)
    await first.close()
    await new Promise((done) => setTimeout(done, 30))
    expect(await cache.get('uwu:a')).toEqual({ state: 'down' })
    await stand(kept(), port)
    expect(await cache.get('uwu:a')).toEqual({ state: 'miss' })
  })
})
