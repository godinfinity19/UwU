// The lookup sources of the acceptance protocol. Each fetcher returns facts or null, never a verdict.
// Parsers are exported apart from the fetchers so they can be tested on recorded answers.
// None of these lookups sends traffic through the proxy: they take the IP as a string.
import { connect } from 'node:net'
import { promises as dns } from 'node:dns'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { htmlLines, readIpinfoPage, readScamalyticsPage } from './pages.mjs'

export const USER_AGENT = 'uwumat9-egress-acceptance/1.0 (+https://uwumat9.com)'
const TIMEOUT_MS = 20_000
const DAY_MS = 86_400_000

/** GET a URL with our user agent and a timeout. Returns { status, text } or { error }. */
async function get(url, headers = {}) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': USER_AGENT, ...headers }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    return { status: res.status, text: await res.text() }
  } catch (error) {
    return { error: error.message }
  }
}

async function getJson(url, headers) {
  const res = await get(url, { accept: 'application/json', ...headers })
  if (res.error) return res
  try {
    return { status: res.status, json: JSON.parse(res.text) }
  } catch {
    return { status: res.status, error: `not JSON (HTTP ${res.status})` }
  }
}

const ripe = (endpoint, ip) => `https://stat.ripe.net/data/${endpoint}/data.json?resource=${ip}&sourceapp=uwumat9`

/** Prefix length of "a.b.c.d/n", or of a range "a.b.c.d - e.f.g.h" (rounded down). */
export function blockBits(spec) {
  const text = String(spec || '')
  const cidr = text.match(/\/(\d{1,3})\b/)
  if (cidr) return Number(cidr[1])
  const range = text.match(/(\d+\.\d+\.\d+\.\d+)\s*-\s*(\d+\.\d+\.\d+\.\d+)/)
  if (!range) return null
  const toInt = (ip) => ip.split('.').reduce((n, o) => n * 256 + Number(o), 0)
  const size = toInt(range[2]) - toInt(range[1]) + 1
  return 32 - Math.floor(Math.log2(size))
}

/** The most specific whois record RIPEstat returns: holder, status and dates. */
export function parseWhois(data) {
  const records = (data?.records || []).map((r) => Object.fromEntries(r.map(({ key, value }) => [key.toLowerCase(), value])))
  const blocks = records
    .map((r) => ({ r, bits: blockBits(r.inetnum || r.cidr || r.netrange || r.inet6num) }))
    .filter((b) => b.bits != null)
    .sort((a, b) => b.bits - a.bits)
  if (!blocks.length) return null
  const r = blocks[0].r
  return {
    block: r.inetnum || r.cidr || r.netrange || r.inet6num,
    holder: r['org-name'] || r.orgname || r.organization || r.descr || r.owner || null,
    netname: r.netname || null,
    status: r.status || r.nettype || null,
    created: r.created || r.regdate || null,
    lastModified: r['last-modified'] || r.updated || null,
  }
}

/**
 * How long the current origin has announced this block without a break, from RIPEstat's
 * routing-history. Less specific prefixes of other networks (a /8 announced in 2000) are ignored;
 * another origin on this block or a more specific one is an origin change.
 */
export function parseRouteAge(data, { origin, prefix, now }) {
  const bits = Number(String(prefix).split('/')[1])
  const same = (p) => Number(p.prefix.split('/')[1]) >= bits
  const mine = (data?.by_origin || []).filter((o) => String(o.origin) === String(origin))
  const timelines = mine
    .flatMap((o) => o.prefixes.filter(same).flatMap((p) => p.timelines))
    .map((t) => ({ start: new Date(t.starttime + 'Z'), end: new Date(t.endtime + 'Z') }))
    .sort((a, b) => a.start - b.start)
  if (!timelines.length) return { continuousDays: null, originChangedDays: null }
  let start = timelines[timelines.length - 1].start
  for (let i = timelines.length - 2; i >= 0; i--) {
    if (start - timelines[i].end > DAY_MS) break
    start = timelines[i].start
  }
  const others = (data?.by_origin || []).filter((o) => String(o.origin) !== String(origin))
  const lastOther = others
    .flatMap((o) => o.prefixes.filter(same).flatMap((p) => p.timelines))
    .map((t) => new Date(t.endtime + 'Z'))
    .sort((a, b) => b - a)[0]
  return {
    firstSeen: start.toISOString().slice(0, 10),
    continuousDays: Math.floor((now - start) / DAY_MS),
    originChangedDays: lastOther ? Math.floor((now - lastOther) / DAY_MS) : null,
  }
}

/** The data line of bgp.tools' whois: AS | IP | BGP Prefix | CC | Registry | Allocated | AS Name. */
export function parseBgpToolsWhois(text) {
  const line = String(text).split(/\r?\n/).find((l) => /^\s*\d+\s*\|/.test(l))
  if (!line) return null
  const [asn, ip, prefix, cc, registry, allocated, asName] = line.split('|').map((s) => s.trim())
  return { asn, ip, prefix, cc, registry, allocated, asName }
}

/** Ask a whois server on TCP 43 (Windows has no whois command). */
export function whois(host, query, timeoutMs = TIMEOUT_MS) {
  return new Promise((resolve) => {
    let text = ''
    const socket = connect(43, host, () => socket.write(query + '\r\n'))
    socket.setTimeout(timeoutMs, () => socket.destroy(new Error('timeout')))
    socket.on('data', (d) => (text += d))
    socket.on('close', () => resolve(text))
    socket.on('error', () => resolve(text))
  })
}

/** Is "AS<asn>," a line of a bgp.tools tag list? */
export function inTagList(csv, asn) {
  return String(csv).split(/\r?\n/).some((l) => l.startsWith(`AS${String(asn).replace(/^AS/i, '')},`))
}

// A real tag list has hundreds of "AS<n>,<name>" lines. Anything else (a rate-limit page, an
// error) must read as "unknown", never as "not listed": that once turned AS51167 into a pass.
const MIN_TAG_LINES = 50
export function isTagList(res) {
  if (!res || res.error || res.status !== 200) return false
  return String(res.text).split(/\r?\n/).filter((l) => /^AS\d+,/.test(l)).length >= MIN_TAG_LINES
}

/**
 * A bgp.tools tag list, fetched once per run folder and day (bgp.tools refuses clients that fetch
 * too often; it refused this machine after a few runs on 2026-11-10). Returns the CSV or null.
 */
async function tagList(name, cacheDir, now) {
  const file = cacheDir && join(cacheDir, `bgptools-${name}-${now.toISOString().slice(0, 10)}.csv`)
  if (file && existsSync(file)) return readFileSync(file, 'utf8')
  const res = await get(`https://bgp.tools/tags/${name}.csv`)
  if (!isTagList(res)) return null
  if (file) writeFileSync(file, res.text)
  return res.text
}

/** Every keyless source, plus AbuseIPDB and IPQS when their keys are set. `cacheDir` keeps the tag lists. */
export async function gatherFacts(ip, { env = process.env, now = new Date(), cacheDir = null } = {}) {
  const [networkInfo, whoisRes, history, rdns, bgpRaw, ipinfoJson, ipinfoHtml, scamHtml, greyNoise] = await Promise.all([
    getJson(ripe('network-info', ip)),
    getJson(ripe('whois', ip)),
    getJson(ripe('routing-history', ip)),
    getJson(ripe('reverse-dns-ip', ip)),
    whois('bgp.tools', ` -v ${ip}`),
    env.IPINFO_TOKEN
      ? getJson(`https://api.ipinfo.io/lite/${ip}`, { authorization: `Bearer ${env.IPINFO_TOKEN}` })
      : getJson(`https://ipinfo.io/${ip}/json`),
    get(`https://ipinfo.io/${ip}`, { accept: 'text/html' }),
    get(`https://scamalytics.com/ip/${ip}`, { accept: 'text/html' }),
    getJson(`https://api.greynoise.io/v3/community/${ip}`),
  ])
  const ni = networkInfo.json?.data
  const bgptools = parseBgpToolsWhois(bgpRaw)
  const asn = ni?.asns?.[0] || bgptools?.asn
  const [vpsh, dsl, peeringdb, abuseipdb, ipqs, ptr] = await Promise.all([
    tagList('vpsh', cacheDir, now),
    tagList('dsl', cacheDir, now),
    asn ? getJson(`https://www.peeringdb.com/api/net?asn=${asn}`) : {},
    env.ABUSEIPDB_KEY
      ? getJson(`https://api.abuseipdb.com/api/v2/check?ipAddress=${ip}&maxAgeInDays=365`, { key: env.ABUSEIPDB_KEY })
      : null,
    // IPQS takes its key in the URL path (its documented form); the URL is never logged.
    env.IPQS_KEY ? getJson(`https://ipqualityscore.com/api/json/ip/${env.IPQS_KEY}/${ip}?strictness=1`) : null,
    dns.reverse(ip).catch(() => []),
  ])
  const info = ipinfoJson.json || {}
  const ipinfoAsn = String(info.asn || info.org || '').match(/AS\d+/)?.[0] || null
  return {
    ip,
    at: now.toISOString(),
    ripe: ni ? { asns: ni.asns, prefix: ni.prefix } : null,
    whois: parseWhois(whoisRes.json?.data),
    route: ni ? parseRouteAge(history.json?.data, { origin: ni.asns[0], prefix: ni.prefix, now }) : null,
    reverseNames: [...new Set([...(rdns.json?.data?.result || []), ...ptr])],
    bgptools,
    inVpsh: vpsh && asn ? inTagList(vpsh, asn) : null,
    inDsl: dsl && asn ? inTagList(dsl, asn) : null,
    peeringdbType: peeringdb.json?.data?.[0]?.info_types?.join('/') || peeringdb.json?.data?.[0]?.info_type || null,
    ipinfo: ipinfoAsn ? {
      asn: ipinfoAsn,
      asName: info.as_name || String(info.org || '').replace(/^AS\d+\s*/, '') || null,
      country: info.country_code || info.country || null,
    } : null,
    ipinfoPage: ipinfoHtml.text ? readIpinfoPage(htmlLines(ipinfoHtml.text)) : null,
    scamalytics: scamHtml.text ? readScamalyticsPage(htmlLines(scamHtml.text)) : null,
    greyNoise: greyNoise.json ? { status: greyNoise.status, ...greyNoise.json } : null,
    abuseipdb: abuseipdb?.json?.data || null,
    ipqs: ipqs?.json?.success ? ipqs.json : null,
    keys: { abuseipdb: Boolean(env.ABUSEIPDB_KEY), ipqs: Boolean(env.IPQS_KEY), ipinfo: Boolean(env.IPINFO_TOKEN) },
  }
}
