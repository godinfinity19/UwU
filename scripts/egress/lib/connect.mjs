// Which address does the world see when we go through the proxy? One HTTPS request tunnelled with
// HTTP CONNECT, written with node:net and node:tls so that nothing depends on curl (on Windows
// PowerShell `curl` is another command). A certificate error through the proxy is reported as TLS,
// never bypassed: it can mean interception.
import { connect, isIP } from 'node:net'
import { connect as tlsConnect } from 'node:tls'
import { USER_AGENT } from './sources.mjs'

/** host, port and an optional Basic credential from http://[user:pass@]host:port. */
export function parseProxy(url) {
  const u = new URL(url)
  if (u.protocol !== 'http:') throw new Error('the proxy URL must start with http://')
  const auth = u.username ? Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString('base64') : null
  return { host: u.hostname, port: Number(u.port || 80), auth }
}

/** The body of an HTTP/1.1 response, de-chunked when it is chunked. */
export function responseBody(raw) {
  const split = raw.indexOf('\r\n\r\n')
  if (split < 0) return { status: null, body: '' }
  const head = raw.slice(0, split)
  const status = Number(head.match(/^HTTP\/1\.[01] (\d{3})/)?.[1] || 0)
  let body = raw.slice(split + 4)
  if (/\r\ntransfer-encoding:\s*chunked/i.test(head)) {
    let out = ''
    let rest = body
    for (;;) {
      const eol = rest.indexOf('\r\n')
      const size = parseInt(rest.slice(0, eol), 16)
      if (!size) break
      out += rest.slice(eol + 2, eol + 2 + size)
      rest = rest.slice(eol + 2 + size + 2)
    }
    body = out
  }
  return { status, body }
}

/**
 * GET https://target/path through the proxy and return the address in the body:
 * { ok: true, ip, ms } or { ok: false, errorClass: 'PROXY' | 'TLS' | 'HTTP', error, ms }.
 * `secure: false` speaks plain HTTP inside the tunnel (tests only).
 */
export function probeExit({ proxy, target = 'api.ipify.org', port = 443, path = '/', secure = true, timeoutMs = 15_000 }) {
  const { host, port: proxyPort, auth } = parseProxy(proxy)
  const started = Date.now()
  return new Promise((resolve) => {
    let settled = false
    const sockets = []
    const done = (r) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      sockets.forEach((s) => s.destroy())
      resolve({ ...r, ms: Date.now() - started })
    }
    const timer = setTimeout(() => done({ ok: false, errorClass: 'PROXY', error: 'timeout' }), timeoutMs)
    const raw = connect(proxyPort, host)
    sockets.push(raw)
    raw.on('error', (e) => done({ ok: false, errorClass: 'PROXY', error: e.message }))
    raw.on('connect', () => {
      const lines = [`CONNECT ${target}:${port} HTTP/1.1`, `Host: ${target}:${port}`]
      if (auth) lines.push(`Proxy-Authorization: Basic ${auth}`)
      raw.write(lines.join('\r\n') + '\r\n\r\n')
    })
    let head = ''
    const onHead = (d) => {
      head += d.toString('latin1')
      if (!head.includes('\r\n\r\n')) return
      raw.off('data', onHead)
      const line = head.split('\r\n')[0]
      if (!/^HTTP\/1\.[01] 200/.test(line)) return done({ ok: false, errorClass: 'PROXY', error: `proxy answered: ${line}` })
      tunnel()
    }
    raw.on('data', onHead)

    function tunnel() {
      const stream = secure ? tlsConnect({ socket: raw, servername: target }) : raw
      if (secure) {
        sockets.push(stream)
        stream.on('error', (e) => done({ ok: false, errorClass: 'TLS', error: e.message }))
      }
      const ready = secure ? 'secureConnect' : 'ready'
      const send = () => stream.write(
        `GET ${path} HTTP/1.1\r\nHost: ${target}\r\nUser-Agent: ${USER_AGENT}\r\nAccept: text/plain\r\nConnection: close\r\n\r\n`,
      )
      if (secure) stream.once(ready, send)
      else send()
      let text = ''
      stream.on('data', (d) => (text += d.toString('latin1')))
      stream.on('end', () => {
        const { status, body } = responseBody(text)
        const ip = body.trim()
        if (status !== 200) return done({ ok: false, errorClass: 'HTTP', error: `HTTP ${status}` })
        if (!isIP(ip)) return done({ ok: false, errorClass: 'HTTP', error: 'the answer is not an address' })
        done({ ok: true, ip })
      })
    }
  })
}
