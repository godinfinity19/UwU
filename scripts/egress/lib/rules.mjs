// The acceptance protocol's checks as pure functions: facts in, a verdict out (ADR-097).
// Thresholds marked "vendor" come from the source's own documents; "ours" are our policy,
// as set by the research of 2026-11-05 (docs/research/youtube-egress-options.md).

export const PASS = 'PASS'
export const AMBER = 'AMBER'
export const FAIL = 'FAIL'
export const MANUAL = 'MANUAL'
export const SKIPPED = 'SKIPPED'

/** A failed check asks the vendor for one of two things (the protocol's VERDICT). */
export const REPLACE = 'replace'
export const REFUND = 'refund'

const DAY_MS = 86_400_000
export const ROUTE_PASS_DAYS = 365 // ours: same origin for 12 months without a break
export const ROUTE_FAIL_DAYS = 90 // ours: first seen or origin changed within 90 days
export const BLOCK_RECENT_DAYS = 90 // ours: whois created or modified in the last 90 days
export const ABUSE_FAIL_SCORE = 25 // ours
export const ABUSE_RECENT_DAYS = 90 // ours
export const ABUSE_WINDOW_DAYS = 365 // AbuseIPDB's maximum maxAgeInDays (vendor)
export const IPQS_FAIL_SCORE = 75 // vendor: 75 and above is suspicious
export const SCAMALYTICS_MEDIUM = 20 // vendor bands: 0-19 low, 20-59 medium, 60-89 high, 90-100 very high
export const SCAMALYTICS_HIGH = 60
export const ISP_VOTES_NEEDED = 3 // ours: at least three sources call it an access ISP

const GENERIC_WORDS = new Set([
  'gmbh', 'ltd', 'limited', 'inc', 'llc', 'company', 'corp', 'corporation', 'group', 'holding',
  'network', 'networks', 'services', 'communications', 'telecom', 'internet', 'online', 'the',
  'and', 'sas', 'spa', 'srl', 'plc', 'kg', 'co', 'as', 'ag', 'bv', 'oy', 'ab',
])
// A reverse name that says "hosting" anywhere in it ("vmi1.contaboserver.net", "static.your-server.de").
// Not "host": BT's consumer lines are named host86-….btcentralplus.com.
const HOSTING_NAME = /server|vps|vds|hosting|dedicated|colo|datacenter|cloud/i

/** One result per check: an id, a verdict, why, and for a failure what to ask the vendor for. */
function result(id, verdict, why, remedy) {
  return remedy ? { id, verdict, why, remedy } : { id, verdict, why }
}

/** Significant lower-case words of an organisation name, so "Deutsche Telekom AG" ~ "DTAG Deutsche Telekom". */
export function nameWords(name) {
  return new Set(
    String(name || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length >= 3 && !GENERIC_WORDS.has(w)),
  )
}

function shareWord(a, b) {
  const wb = nameWords(b)
  return [...nameWords(a)].some((w) => wb.has(w))
}

function daysBetween(fromIso, now) {
  return Math.floor((now.getTime() - new Date(fromIso).getTime()) / DAY_MS)
}

/** A1: one origin ASN, the same in three independent sources, and the one the vendor named. */
export function checkOrigin({ ripe, bgptools, ipinfo, expectedAsn }) {
  const id = 'A1 origin ASN'
  if (!ripe || !bgptools || !ipinfo) {
    const missing = [!ripe && 'RIPEstat', !bgptools && 'bgp.tools', !ipinfo && 'ipinfo'].filter(Boolean)
    return result(id, AMBER, `source unavailable: ${missing.join(', ')}`)
  }
  if (ripe.asns.length !== 1) return result(id, FAIL, `prefix has ${ripe.asns.length} origins`, REFUND)
  const seen = [ripe.asns[0], bgptools.asn, ipinfo.asn].map((a) => String(a).replace(/^AS/i, ''))
  if (new Set(seen).size !== 1) return result(id, FAIL, `sources disagree: ${seen.join(' / ')}`, REFUND)
  if (expectedAsn && String(expectedAsn) !== seen[0]) {
    return result(id, FAIL, `AS${seen[0]} is not the AS${expectedAsn} the vendor named`, REFUND)
  }
  return result(id, PASS, `AS${seen[0]} in RIPEstat, bgp.tools and ipinfo${expectedAsn ? ', as named' : ''}`)
}

/** Each source's reading of the network: 'isp', 'hosting', or null when it has no reading. */
function votesOf({ ipinfoAsType, scamalytics, abuseipdbUsage, ipqsConnection }) {
  const votes = []
  if (ipinfoAsType) votes.push(['ipinfo AS type', /^isp$/i.test(ipinfoAsType) ? 'isp' : /hosting/i.test(ipinfoAsType) ? 'hosting' : null, ipinfoAsType])
  if (scamalytics && typeof scamalytics.datacenter === 'boolean') {
    const hosted = scamalytics.datacenter || scamalytics.server
    votes.push(['Scamalytics datacenter', hosted ? 'hosting' : 'isp', hosted ? 'datacenter or server' : 'not a datacenter'])
  }
  if (abuseipdbUsage) {
    const v = /fixed line isp/i.test(abuseipdbUsage) ? 'isp' : /data center|hosting|transit/i.test(abuseipdbUsage) ? 'hosting' : null
    votes.push(['AbuseIPDB usageType', v, abuseipdbUsage])
  }
  if (ipqsConnection) {
    const v = /residential|corporate/i.test(ipqsConnection) ? 'isp' : /data center/i.test(ipqsConnection) ? 'hosting' : null
    votes.push(['IPQS connection_type', v, ipqsConnection])
  }
  return votes
}

/** A2: an access ISP by at least three sources, with no source calling it hosting. */
export function checkAccessIsp(facts) {
  const id = 'A2 access ISP'
  if (facts.inVpsh) return result(id, FAIL, 'the ASN is in bgp.tools vpsh (VPS hosting)', REFUND)
  const votes = votesOf(facts)
  const hosting = votes.filter(([, v]) => v === 'hosting')
  if (hosting.length) {
    return result(id, FAIL, `hosting by ${hosting.map(([s, , raw]) => `${s} (${raw})`).join(', ')}`, REFUND)
  }
  const isp = votes.filter(([, v]) => v === 'isp')
  const ambers = []
  if (facts.inVpsh == null) ambers.push('the bgp.tools vpsh list could not be read: run the lookup again later')
  if (/mobile/i.test(facts.abuseipdbUsage || '')) ambers.push('AbuseIPDB says Mobile ISP')
  if (/corporate/i.test(facts.ipqsConnection || '')) ambers.push('IPQS says Corporate (a business line)')
  const support = [facts.inDsl && 'in bgp.tools dsl', facts.peeringdbType && `PeeringDB ${facts.peeringdbType}`].filter(Boolean)
  const tail = support.length ? `; supporting: ${support.join(', ')}` : ''
  if (isp.length < ISP_VOTES_NEEDED) {
    return result(id, AMBER, `${isp.length} of ${ISP_VOTES_NEEDED} ISP votes (${isp.map(([s]) => s).join(', ') || 'none'})${tail}`)
  }
  if (ambers.length) return result(id, AMBER, `${ambers.join('; ')}${tail}`)
  return result(id, PASS, `${isp.length} ISP votes, none hosting${tail}`)
}

/** A3: the exact block is held by the same ISP, and was not just created or changed. */
export function checkBlockHolder({ whois, asName, now }) {
  const id = 'A3 block holder'
  if (!whois) return result(id, AMBER, 'no whois record')
  const holder = [whois.holder, whois.netname].filter(Boolean).join(' / ')
  if (/proxy|lease|leasing|ipxo|hosting|cloud|server/i.test(holder)) {
    return result(id, FAIL, `block held by ${holder}`, REPLACE)
  }
  const changed = [whois.created, whois.lastModified].filter(Boolean).map((d) => daysBetween(d, now))
  if (changed.some((d) => d < BLOCK_RECENT_DAYS)) {
    return result(id, AMBER, `${holder}; created or modified ${Math.min(...changed)} days ago`)
  }
  if (!shareWord(whois.holder || whois.netname, asName)) {
    return result(id, MANUAL, `compare by hand: block holder "${holder}" vs AS name "${asName}"`)
  }
  return result(id, PASS, `${holder} holds the block, as the AS name says`)
}

/** A4: the same origin has announced this block without a break for long enough. */
export function checkRouteAge({ continuousDays, originChangedDays }) {
  const id = 'A4 route age'
  if (continuousDays == null) return result(id, AMBER, 'no routing history for the current origin')
  if (originChangedDays != null && originChangedDays < ROUTE_FAIL_DAYS) {
    return result(id, FAIL, `origin changed ${originChangedDays} days ago`, REPLACE)
  }
  if (continuousDays < ROUTE_FAIL_DAYS) return result(id, FAIL, `routed for ${continuousDays} days only`, REPLACE)
  if (continuousDays < ROUTE_PASS_DAYS) return result(id, AMBER, `routed for ${continuousDays} days (3 to 12 months)`)
  return result(id, PASS, `routed for ${continuousDays} days without a break`)
}

/** A5 (supporting): the reverse name belongs to the ISP and does not look like a hosting name. */
export function checkReverseDns({ names, asName }) {
  const id = 'A5 reverse DNS'
  if (!names || !names.length) return result(id, AMBER, 'no PTR record (inconclusive)')
  const hostingStyle = names.find((n) => HOSTING_NAME.test(n))
  if (hostingStyle) return result(id, FAIL, `hosting-style name ${hostingStyle}`, REPLACE)
  if (names.some((n) => shareWord(n.replace(/\./g, ' '), asName))) return result(id, PASS, names.join(', '))
  return result(id, MANUAL, `compare by hand: ${names.join(', ')} vs ${asName}`)
}

/** A6: geolocation matches the country that was ordered. */
export function checkGeo({ ordered, countries }) {
  const id = 'A6 geolocation'
  const known = Object.entries(countries).filter(([, c]) => c)
  const off = known.filter(([, c]) => c.toUpperCase() !== String(ordered).toUpperCase())
  if (!known.length) return result(id, AMBER, 'no geolocation')
  if (off.length) return result(id, AMBER, `ordered ${ordered}; ${off.map(([s, c]) => `${s} says ${c}`).join(', ')}`)
  return result(id, PASS, `${ordered} in ${known.map(([s]) => s).join(', ')}`)
}

/** R1: Spamhaus, read by the owner in a browser (its pages refuse scripts). PBL is expected. */
export function checkSpamhaus({ manual, scamalyticsSaysListed }) {
  const id = 'R1 Spamhaus'
  if (scamalyticsSaysListed) return result(id, FAIL, 'Scamalytics lists the IP on Spamhaus', REPLACE)
  if (!manual) return result(id, MANUAL, 'open check.spamhaus.org in a browser; PBL is fine, SBL/CSS/XBL/DROP is not')
  if (manual === 'listed') return result(id, FAIL, 'listed in SBL, CSS, XBL or DROP', REPLACE)
  return result(id, PASS, manual === 'pbl' ? 'only in PBL, which is expected' : 'not listed')
}

/** R2: AbuseIPDB over 365 days. */
export function checkAbuseIpdb(data, now) {
  const id = 'R2 AbuseIPDB'
  if (!data) return result(id, SKIPPED, 'no ABUSEIPDB_KEY')
  const age = data.lastReportedAt ? daysBetween(data.lastReportedAt, now) : null
  if (data.abuseConfidenceScore >= ABUSE_FAIL_SCORE) return result(id, FAIL, `score ${data.abuseConfidenceScore}`, REPLACE)
  if (age != null && age < ABUSE_RECENT_DAYS) return result(id, FAIL, `reported ${age} days ago`, REPLACE)
  if (data.totalReports > 0 || data.abuseConfidenceScore > 0) {
    return result(id, AMBER, `${data.totalReports} reports, the last ${age} days ago, score ${data.abuseConfidenceScore}`)
  }
  return result(id, PASS, 'score 0, no report in 365 days')
}

/**
 * R3: IPQS fraud score and flags. The research's replace triggers are a score of 75 or more,
 * recent_abuse and bot_status; a Tor flag or high abuse velocity is added as one. A VPN flag,
 * medium velocity or a non-Residential connection blocks PASS without being a replace trigger.
 * A proxy flag is expected for any commercial proxy.
 * Without a key, the owner can read IPQS's free lookup page (`handReading` 'low' or 'risky'): it
 * shows the risk band and the VPN/proxy/Tor flags, not the score or the connection type, so a
 * 'low' reading passes R3 and leaves the connection type to A2.
 */
export function checkIpqs(data, handReading) {
  const id = 'R3 IPQS'
  if (!data && handReading === 'low') return result(id, PASS, 'read by hand on the free page: low risk, no VPN, proxy or Tor flag (no score or connection type shown)')
  if (!data && handReading === 'risky') return result(id, FAIL, 'read by hand on the free page: risky or flagged', REPLACE)
  if (!data) return result(id, SKIPPED, 'no IPQS_KEY')
  const bad = []
  if (data.fraud_score >= IPQS_FAIL_SCORE) bad.push(`fraud_score ${data.fraud_score}`)
  if (data.recent_abuse) bad.push('recent_abuse')
  if (data.bot_status) bad.push('bot_status')
  if (data.tor || data.active_tor) bad.push('tor')
  if (/high/i.test(data.abuse_velocity || '')) bad.push('abuse_velocity high')
  if (bad.length) return result(id, FAIL, bad.join(', '), REPLACE)
  const soft = []
  if (data.vpn || data.active_vpn) soft.push('vpn flag')
  if (/medium/i.test(data.abuse_velocity || '')) soft.push('abuse_velocity medium')
  if (!/residential/i.test(data.connection_type || '')) soft.push(`connection_type ${data.connection_type}`)
  if (soft.length) return result(id, AMBER, `fraud_score ${data.fraud_score}; ${soft.join(', ')}`)
  return result(id, PASS, `fraud_score ${data.fraud_score}, Residential${data.proxy ? ', proxy flag (expected)' : ''}`)
}

/** R4: Scamalytics score band, read from its public page. */
export function checkScamalytics(page) {
  const id = 'R4 Scamalytics'
  if (!page || page.score == null) return result(id, MANUAL, 'page not parsed; open scamalytics.com/ip/<ip>')
  if (page.score >= SCAMALYTICS_HIGH) return result(id, FAIL, `score ${page.score} (high)`, REPLACE)
  if (page.score >= SCAMALYTICS_MEDIUM) return result(id, AMBER, `score ${page.score} (medium)`)
  return result(id, PASS, `score ${page.score} (low)`)
}

/** R5: GreyNoise community: 404 means never seen scanning. */
export function checkGreyNoise(data) {
  const id = 'R5 GreyNoise'
  if (!data) return result(id, AMBER, 'no answer')
  if (data.noise || data.classification === 'malicious') {
    return result(id, FAIL, `noise ${data.noise}, ${data.classification || 'unclassified'}`, REPLACE)
  }
  return result(id, PASS, data.status === 404 ? 'not observed scanning' : 'no noise')
}

/** R6: ipinfo's public page: VPN, Tor, Relay and Hosting must all be not detected. */
export function checkIpinfoPrivacy(page) {
  const id = 'R6 ipinfo privacy'
  if (!page || !page.privacy) return result(id, MANUAL, 'page not parsed; open ipinfo.io/<ip>')
  const hit = ['VPN', 'Tor', 'Relay', 'Hosting'].filter((k) => page.privacy[k] === true)
  if (hit.length) return result(id, FAIL, `${hit.join(', ')} detected`, REPLACE)
  return result(id, PASS, 'VPN, Tor, Relay and Hosting not detected')
}

/**
 * E1: has the IP been seen inside a residential-proxy service? Free sources give no date, so a
 * detection at delivery counts as before our term (replace), and a new one at the end of the
 * window as inside our term (refund): the IP is being shared.
 */
export function checkProxyService({ phase, ipinfoResProxy, scamalyticsResProxy, atDelivery }) {
  const id = 'E1 proxy service'
  const now = [ipinfoResProxy && 'ipinfo', scamalyticsResProxy && 'Scamalytics'].filter(Boolean)
  if (!now.length) return result(id, PASS, 'no residential-proxy detection')
  if (phase === 'end' && atDelivery === false) {
    return result(id, FAIL, `new detection inside our term by ${now.join(', ')}: shared`, REFUND)
  }
  return result(id, FAIL, `detected by ${now.join(', ')} at delivery`, REPLACE)
}
