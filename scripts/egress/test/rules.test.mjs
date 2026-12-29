// The protocol's thresholds, against our own Contabo address (measured 2026-11-10) and worked examples.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  PASS, AMBER, FAIL, MANUAL, SKIPPED, REPLACE, REFUND,
  checkOrigin, checkAccessIsp, checkBlockHolder, checkRouteAge, checkReverseDns, checkGeo,
  checkSpamhaus, checkAbuseIpdb, checkIpqs, checkScamalytics, checkGreyNoise, checkIpinfoPrivacy,
  checkProxyService,
} from '../lib/rules.mjs'

const NOW = new Date('2026-11-10T12:00:00Z')
const daysAgo = (n) => new Date(NOW.getTime() - n * 86_400_000).toISOString()

test('our Contabo address has the shape of a failure', () => {
  // RIPEstat, bgp.tools and ipinfo all said AS51167 on 2026-11-10; it is in bgp.tools vpsh.
  assert.equal(checkOrigin({ ripe: { asns: ['51167'] }, bgptools: { asn: '51167' }, ipinfo: { asn: 'AS51167' } }).verdict, PASS)
  const a2 = checkAccessIsp({ inVpsh: true, ipinfoAsType: 'Hosting' })
  assert.equal(a2.verdict, FAIL)
  assert.equal(a2.remedy, REFUND)
  // Announced by AS51167 since 2026-05-31: 163 days on 2026-11-10.
  assert.equal(checkRouteAge({ continuousDays: 163 }).verdict, AMBER)
  assert.equal(checkReverseDns({ names: ['vmi1234567.contaboserver.net'], asName: 'Contabo GmbH' }).verdict, FAIL)
  assert.equal(checkGeo({ ordered: 'DE', countries: { ipinfo: 'FR', scamalytics: 'DE' } }).verdict, AMBER)
  assert.equal(checkScamalytics({ score: 16 }).verdict, PASS)
  assert.equal(checkGreyNoise({ status: 404, noise: false, riot: false }).verdict, PASS)
  const r6 = checkIpinfoPrivacy({ privacy: { VPN: false, Proxy: false, Tor: false, Relay: false, Hosting: true } })
  assert.equal(r6.verdict, FAIL)
  assert.equal(r6.remedy, REPLACE)
})

test('A1 fails when the sources disagree or the vendor named another network', () => {
  const ripe = { asns: ['3320'] }
  assert.equal(checkOrigin({ ripe, bgptools: { asn: '3320' }, ipinfo: { asn: 'AS3209' } }).verdict, FAIL)
  assert.equal(checkOrigin({ ripe, bgptools: { asn: '3320' }, ipinfo: { asn: 'AS3320' }, expectedAsn: '3209' }).verdict, FAIL)
  assert.equal(checkOrigin({ ripe: { asns: ['3320', '64500'] }, bgptools: { asn: '3320' }, ipinfo: { asn: '3320' } }).verdict, FAIL)
  assert.equal(checkOrigin({ ripe, bgptools: null, ipinfo: { asn: '3320' } }).verdict, AMBER)
})

test('A2 needs three ISP votes and no hosting vote', () => {
  const clean = {
    inVpsh: false,
    ipinfoAsType: 'ISP',
    scamalytics: { datacenter: false, server: false },
    abuseipdbUsage: 'Fixed Line ISP',
    ipqsConnection: 'Residential',
    inDsl: true,
  }
  assert.equal(checkAccessIsp(clean).verdict, PASS)
  assert.equal(checkAccessIsp({ ...clean, abuseipdbUsage: undefined, ipqsConnection: undefined }).verdict, AMBER)
  assert.equal(checkAccessIsp({ ...clean, ipqsConnection: 'Corporate' }).verdict, AMBER)
  assert.equal(checkAccessIsp({ ...clean, abuseipdbUsage: 'Data Center/Web Hosting/Transit' }).verdict, FAIL)
})

test('A2 is never a pass while the vpsh list could not be read', () => {
  const a2 = checkAccessIsp({ inVpsh: null, ipinfoAsType: 'ISP', scamalytics: { datacenter: false, server: false }, abuseipdbUsage: 'Fixed Line ISP', ipqsConnection: 'Residential' })
  assert.equal(a2.verdict, AMBER)
  assert.match(a2.why, /vpsh list could not be read/)
})

test('A2 does not count a Scamalytics page it could not read as an ISP vote', () => {
  const one = checkAccessIsp({ ipinfoAsType: 'ISP', scamalytics: { datacenter: undefined }, abuseipdbUsage: 'Fixed Line ISP' })
  assert.equal(one.verdict, AMBER)
  assert.match(one.why, /^2 of 3/)
})

test('A3 checks who holds the block and how recently it changed', () => {
  const old = { created: '2010-03-01T00:00:00Z', lastModified: '2019-01-01T00:00:00Z' }
  assert.equal(checkBlockHolder({ whois: { holder: 'Deutsche Telekom AG', ...old }, asName: 'Deutsche Telekom AG', now: NOW }).verdict, PASS)
  assert.equal(checkBlockHolder({ whois: { holder: 'Deutsche Telekom AG', created: daysAgo(30) }, asName: 'Deutsche Telekom AG', now: NOW }).verdict, AMBER)
  const leased = checkBlockHolder({ whois: { holder: 'IPXO LLC', ...old }, asName: 'Deutsche Telekom AG', now: NOW })
  assert.equal(leased.verdict, FAIL)
  assert.equal(leased.remedy, REPLACE)
  assert.equal(checkBlockHolder({ whois: { holder: 'Foo Kabel GmbH', ...old }, asName: 'Bar Telecom', now: NOW }).verdict, MANUAL)
})

test('A4 route age bands', () => {
  assert.equal(checkRouteAge({ continuousDays: 400 }).verdict, PASS)
  assert.equal(checkRouteAge({ continuousDays: 60 }).verdict, FAIL)
  assert.equal(checkRouteAge({ continuousDays: 400, originChangedDays: 30 }).verdict, FAIL)
  assert.equal(checkRouteAge({ continuousDays: null }).verdict, AMBER)
})

test('A5 reverse names', () => {
  assert.equal(checkReverseDns({ names: [], asName: 'Deutsche Telekom AG' }).verdict, AMBER)
  assert.equal(checkReverseDns({ names: ['p5b0a1.dip0.telekom.de'], asName: 'Deutsche Telekom AG' }).verdict, PASS)
  assert.equal(checkReverseDns({ names: ['host86-1.range86-1.btcentralplus.com'], asName: 'British Telecommunications' }).verdict, MANUAL)
  assert.equal(checkReverseDns({ names: ['static.1.2.3.4.clients.your-server.de'], asName: 'Hetzner Online GmbH' }).verdict, FAIL)
})

test('R1 Spamhaus is read by hand; PBL is fine', () => {
  assert.equal(checkSpamhaus({}).verdict, MANUAL)
  assert.equal(checkSpamhaus({ manual: 'pbl' }).verdict, PASS)
  assert.equal(checkSpamhaus({ manual: 'clean' }).verdict, PASS)
  assert.equal(checkSpamhaus({ manual: 'listed' }).verdict, FAIL)
  assert.equal(checkSpamhaus({ manual: 'clean', scamalyticsSaysListed: true }).verdict, FAIL)
})

test('R2 AbuseIPDB', () => {
  assert.equal(checkAbuseIpdb(null, NOW).verdict, SKIPPED)
  assert.equal(checkAbuseIpdb({ abuseConfidenceScore: 0, totalReports: 0, lastReportedAt: null }, NOW).verdict, PASS)
  assert.equal(checkAbuseIpdb({ abuseConfidenceScore: 30, totalReports: 9, lastReportedAt: daysAgo(200) }, NOW).verdict, FAIL)
  assert.equal(checkAbuseIpdb({ abuseConfidenceScore: 0, totalReports: 1, lastReportedAt: daysAgo(10) }, NOW).verdict, FAIL)
  assert.equal(checkAbuseIpdb({ abuseConfidenceScore: 0, totalReports: 2, lastReportedAt: daysAgo(200) }, NOW).verdict, AMBER)
})

test('R3 IPQS', () => {
  const clean = { fraud_score: 10, recent_abuse: false, bot_status: false, abuse_velocity: 'none', connection_type: 'Residential', proxy: true }
  assert.equal(checkIpqs(null).verdict, SKIPPED)
  assert.equal(checkIpqs(clean).verdict, PASS)
  assert.equal(checkIpqs({ ...clean, fraud_score: 75 }).verdict, FAIL)
  assert.equal(checkIpqs({ ...clean, bot_status: true }).verdict, FAIL)
  assert.equal(checkIpqs({ ...clean, vpn: true }).verdict, AMBER)
  assert.equal(checkIpqs({ ...clean, connection_type: 'Corporate' }).verdict, AMBER)
})

test('R3 IPQS read by hand on the free page when there is no key', () => {
  assert.equal(checkIpqs(null, 'low').verdict, PASS)
  assert.match(checkIpqs(null, 'low').why, /by hand/)
  assert.equal(checkIpqs(null, 'risky').verdict, FAIL)
  assert.equal(checkIpqs(null, 'risky').remedy, 'replace')
  assert.equal(checkIpqs(null, undefined).verdict, SKIPPED)
  const keyed = { fraud_score: 90, recent_abuse: false, bot_status: false, connection_type: 'Residential' }
  assert.equal(checkIpqs(keyed, 'low').verdict, FAIL, 'the API answer wins over a hand reading')
})

test('R4 Scamalytics bands are the vendor’s own', () => {
  assert.equal(checkScamalytics({ score: 19 }).verdict, PASS)
  assert.equal(checkScamalytics({ score: 20 }).verdict, AMBER)
  assert.equal(checkScamalytics({ score: 60 }).verdict, FAIL)
  assert.equal(checkScamalytics({ score: null }).verdict, MANUAL)
})

test('E1 a proxy-service detection is replaced at delivery and refunded when it appears during our term', () => {
  assert.equal(checkProxyService({ phase: 't0' }).verdict, PASS)
  const atDelivery = checkProxyService({ phase: 't0', ipinfoResProxy: true })
  assert.equal(atDelivery.remedy, REPLACE)
  const during = checkProxyService({ phase: 'end', scamalyticsResProxy: true, atDelivery: false })
  assert.equal(during.remedy, REFUND)
})
