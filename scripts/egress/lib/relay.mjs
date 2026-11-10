// The traffic meter: a TCP relay between yt-dlp and the proxy that counts every byte both ways and
// cuts everything off at a budget. Refunds are capped by traffic (IPRoyal: 500 MB), so the meter is
// what keeps the test refundable. It replaces the iptables counters of the Linux protocol; the
// vendor's dashboard counter is compared with it at the end (a gap means someone else's traffic).
import { createServer, connect } from 'node:net'

export const MB = 1024 * 1024

/**
 * Start a relay on listenHost:listenPort (0 = any free port) to upstreamHost:upstreamPort.
 * Returns { port, stats(), close() }. Once bytes in + out reach budgetBytes, every open connection
 * is dropped and the relay stops accepting: what yt-dlp then reports is a proxy error, not traffic.
 * `carried` continues an earlier count, so a restarted relay never opens a second budget.
 */
export function startRelay({ listenHost = '127.0.0.1', listenPort = 0, upstreamHost, upstreamPort, budgetBytes, carried = {}, onChange = () => {} }) {
  const live = new Set()
  const stats = {
    bytesUp: carried.bytesUp || 0,
    bytesDown: carried.bytesDown || 0,
    connections: carried.connections || 0,
    budgetBytes,
    budgetHit: false,
    startedAt: carried.startedAt || new Date().toISOString(),
  }
  if (stats.bytesUp + stats.bytesDown >= budgetBytes) {
    return Promise.reject(new Error(`the budget is already used: ${stats.bytesUp + stats.bytesDown} of ${budgetBytes} bytes`))
  }
  const server = createServer()
  const snapshot = () => ({ ...stats, total: stats.bytesUp + stats.bytesDown })

  function stop() {
    for (const s of live) s.destroy()
    live.clear()
    if (server.listening) server.close()
  }

  function count(direction, n) {
    stats[direction] += n
    if (!stats.budgetHit && stats.bytesUp + stats.bytesDown >= budgetBytes) {
      stats.budgetHit = true
      stats.budgetHitAt = new Date().toISOString()
      stop()
    }
    onChange(snapshot())
  }

  server.on('connection', (client) => {
    stats.connections++
    const upstream = connect(upstreamPort, upstreamHost)
    for (const s of [client, upstream]) {
      live.add(s)
      s.on('error', () => {})
      s.on('close', () => {
        live.delete(s)
        client.destroy()
        upstream.destroy()
      })
    }
    client.on('data', (d) => count('bytesUp', d.length))
    upstream.on('data', (d) => count('bytesDown', d.length))
    client.pipe(upstream)
    upstream.pipe(client)
  })

  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(listenPort, listenHost, () => {
      resolve({ port: server.address().port, stats: snapshot, close: stop })
    })
  })
}
