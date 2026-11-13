// The meter and the exit probe, against local servers: an echo upstream and a fake CONNECT proxy.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, connect } from 'node:net'
import { once } from 'node:events'
import { startRelay } from '../lib/relay.mjs'
import { probeExit, parseProxy, responseBody } from '../lib/connect.mjs'

async function listen(server) {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  return server.address().port
}

/** Send `bytes` through a fresh connection and wait until the echo comes back. */
async function roundTrip(port, bytes) {
  const s = connect(port, '127.0.0.1')
  await once(s, 'connect')
  let got = 0
  s.write(Buffer.alloc(bytes, 1))
  for await (const chunk of s) {
    got += chunk.length
    if (got >= bytes) break
  }
  s.destroy()
  return got
}

test('the relay counts both directions and stops at the budget', async () => {
  const echo = createServer((s) => s.pipe(s))
  const upstreamPort = await listen(echo)
  const relay = await startRelay({ upstreamHost: '127.0.0.1', upstreamPort, budgetBytes: 1000 })
  try {
    assert.equal(await roundTrip(relay.port, 300), 300)
    let s = relay.stats()
    assert.equal(s.bytesUp, 300)
    assert.equal(s.bytesDown, 300)
    assert.equal(s.budgetHit, false)

    const big = connect(relay.port, '127.0.0.1')
    await once(big, 'connect')
    big.write(Buffer.alloc(500, 2))
    await once(big, 'close')
    s = relay.stats()
    assert.equal(s.budgetHit, true)
    assert.ok(s.total >= 1000)

    const refused = connect(relay.port, '127.0.0.1')
    const [err] = await once(refused, 'error')
    assert.equal(err.code, 'ECONNREFUSED')
  } finally {
    relay.close()
    echo.close()
  }
})

test('a restarted relay continues the earlier count and will not open a second budget', async () => {
  const echo = createServer((s) => s.pipe(s))
  const upstreamPort = await listen(echo)
  const relay = await startRelay({ upstreamHost: '127.0.0.1', upstreamPort, budgetBytes: 1000, carried: { bytesUp: 300, bytesDown: 300 } })
  try {
    assert.equal(relay.stats().total, 600)
    await roundTrip(relay.port, 100)
    assert.equal(relay.stats().total, 800)
  } finally {
    relay.close()
  }
  await assert.rejects(
    startRelay({ upstreamHost: '127.0.0.1', upstreamPort, budgetBytes: 1000, carried: { bytesUp: 600, bytesDown: 400 } }),
    /already used/,
  )
  echo.close()
})

/** A proxy that tunnels every CONNECT to `to`, or answers with `refuse` instead. */
async function fakeProxy({ to, refuse }) {
  const server = createServer((client) => {
    let head = ''
    client.on('data', function onData(d) {
      head += d
      if (!head.includes('\r\n\r\n')) return
      client.off('data', onData)
      if (refuse) return client.end(`${refuse}\r\n\r\n`)
      const up = connect(to, '127.0.0.1', () => {
        client.write('HTTP/1.1 200 Connection established\r\n\r\n')
        client.pipe(up)
        up.pipe(client)
      })
      up.on('error', () => client.destroy())
    })
  })
  return { server, port: await listen(server) }
}

async function ipServer(response) {
  const server = createServer((s) => s.once('data', () => s.end(response)))
  return { server, port: await listen(server) }
}

test('the exit probe reads the address through the tunnel', async () => {
  const web = await ipServer('HTTP/1.1 200 OK\r\nContent-Length: 11\r\nConnection: close\r\n\r\n203.0.113.7')
  const proxy = await fakeProxy({ to: web.port })
  try {
    const r = await probeExit({ proxy: `http://127.0.0.1:${proxy.port}`, target: '127.0.0.1', port: web.port, secure: false })
    assert.equal(r.ok, true)
    assert.equal(r.ip, '203.0.113.7')
  } finally {
    proxy.server.close()
    web.server.close()
  }
})

test('the exit probe reports a refusing proxy as a proxy error', async () => {
  const proxy = await fakeProxy({ refuse: 'HTTP/1.1 407 Proxy Authentication Required' })
  try {
    const r = await probeExit({ proxy: `http://127.0.0.1:${proxy.port}`, target: '127.0.0.1', port: 9, secure: false })
    assert.equal(r.ok, false)
    assert.equal(r.errorClass, 'PROXY')
    assert.match(r.error, /407/)
  } finally {
    proxy.server.close()
  }
})

test('responseBody de-chunks a chunked answer', () => {
  const raw = 'HTTP/1.1 200 OK\r\nTransfer-Encoding: chunked\r\n\r\n5\r\n203.0\r\n6\r\n.113.7\r\n0\r\n\r\n'
  assert.deepEqual(responseBody(raw), { status: 200, body: '203.0.113.7' })
})

test('parseProxy takes host, port and an optional credential', () => {
  assert.deepEqual(parseProxy('http://198.51.100.5:12323'), { host: '198.51.100.5', port: 12323, auth: null })
  assert.equal(parseProxy('http://user:p%40ss@h:1').auth, Buffer.from('user:p@ss').toString('base64'))
  assert.throws(() => parseProxy('socks5://h:1'), /http:\/\//)
})
