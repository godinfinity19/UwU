// The two public pages, in the line layout they had on 2026-11-10 for our Contabo address.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { htmlLines, readIpinfoPage, readScamalyticsPage } from '../lib/pages.mjs'

// ipinfo: "AS Type" with its value, then the Anonymization block of label/value pairs.
const IPINFO = [
  'ASN', 'AS51167', 'AS Type', 'Hosting', 'Abuse contact',
  'Anonymization', 'Hosting detected',
  'VPN', 'Not detected', 'Proxy', 'Not detected', 'Tor', 'Not detected', 'Relay', 'Not detected',
  'Hosting', 'Detected', 'Residential Proxy', 'Not detected', 'Powered by',
  'Privacy Detection', 'Residential Proxy', 'Places',
]

// Scamalytics: "Datacenter" first heads a question, then carries the value, then names a proxy type.
const SCAMALYTICS = [
  'Fraud Score: 16', '100', 'ASN', '51167', 'Connection type', 'n/a', 'Country Code', 'DE',
  'Datacenter', 'Does the connecting device reside in a datacenter?', 'Datacenter', 'Yes',
  'Scamalytics Proxy Analysis', 'Datacenter', 'VPN',
  'Spamhaus', 'No', 'Anonymizing VPN', 'No', 'Tor Exit Node', 'No', 'Server', 'Yes',
  'Public Proxy', 'No', 'Web Proxy', 'No',
  'Residential Proxy', 'Is this IP address part of a residential proxy network?', 'Residential Proxy', 'No',
]

test('htmlLines keeps the visible text, one element per line', () => {
  const lines = htmlLines('<div><b>AS Type</b><script>x()</script><span>ISP</span>&nbsp;</div><p>Fraud&nbsp;Score: 3</p>')
  assert.deepEqual(lines, ['AS Type', 'ISP', 'Fraud Score: 3'])
})

test('ipinfo: AS type and the anonymization flags', () => {
  const page = readIpinfoPage(IPINFO)
  assert.equal(page.asType, 'Hosting')
  assert.deepEqual(page.privacy, { VPN: false, Proxy: false, Tor: false, Relay: false, Hosting: true, 'Residential Proxy': false })
})

test('ipinfo: a block that changed shape reads as not parsed, never as clean', () => {
  const broken = IPINFO.map((l) => (l === 'Hosting' ? 'Hosting provider' : l))
  assert.equal(readIpinfoPage(broken).privacy, null)
  assert.equal(readIpinfoPage(['Nothing here']).asType, null)
})

test('Scamalytics: score and flags, skipping the label used as a heading', () => {
  const page = readScamalyticsPage(SCAMALYTICS)
  assert.equal(page.score, 16)
  assert.equal(page.countryCode, 'DE')
  assert.equal(page.datacenter, true)
  assert.equal(page.server, true)
  assert.equal(page.spamhaus, false)
  assert.equal(page.residentialProxy, false)
  assert.equal(page.tor, false)
})

test('Scamalytics: missing labels are null', () => {
  const page = readScamalyticsPage(['Fraud Score: x'])
  assert.equal(page.score, null)
  assert.equal(page.datacenter, null)
})
