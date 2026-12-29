// The parsers, on answers in the shape RIPEstat and bgp.tools gave on 2026-11-10, with the addresses set
// aside for tests (RFC 2544).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { blockBits, parseWhois, parseRouteAge, parseBgpToolsWhois, inTagList, isTagList } from '../lib/sources.mjs'

const NOW = new Date('2026-11-10T12:00:00Z')
const kv = (pairs) => Object.entries(pairs).map(([key, value]) => ({ key, value }))

test('blockBits reads a CIDR and a range', () => {
  assert.equal(blockBits('198.18.128.0/18'), 18)
  assert.equal(blockBits('198.18.128.0 - 198.18.191.255'), 18)
  assert.equal(blockBits('nothing'), null)
})

test('parseWhois keeps the most specific record', () => {
  const data = {
    records: [
      kv({ inetnum: '198.0.0.0 - 198.255.255.255', descr: 'Some Registry Holder' }),
      kv({
        inetnum: '198.18.128.0/18', netname: 'TT-20260601', descr: 'Contabo GmbH', status: 'LEGACY',
        created: '2026-05-31T22:06:26Z', 'last-modified': '2026-05-31T22:06:26Z',
      }),
    ],
  }
  assert.deepEqual(parseWhois(data), {
    block: '198.18.128.0/18', holder: 'Contabo GmbH', netname: 'TT-20260601', status: 'LEGACY',
    created: '2026-05-31T22:06:26Z', lastModified: '2026-05-31T22:06:26Z',
  })
  assert.equal(parseWhois({ records: [] }), null)
})

test('parseRouteAge follows the current origin and ignores old covering prefixes', () => {
  const data = {
    by_origin: [
      { origin: '5673', prefixes: [{ prefix: '198.0.0.0/8', timelines: [{ starttime: '2000-08-15T00:00:00', endtime: '2000-09-07T23:59:59' }] }] },
      {
        origin: '51167',
        prefixes: [{
          prefix: '198.18.128.0/18',
          timelines: [
            { starttime: '2026-05-31T00:00:00', endtime: '2026-07-29T23:59:59' },
            { starttime: '2026-07-30T00:00:00', endtime: '2026-08-10T23:59:59' },
            { starttime: '2026-08-11T00:00:00', endtime: '2026-11-10T08:00:00' },
          ],
        }],
      },
    ],
  }
  const age = parseRouteAge(data, { origin: '51167', prefix: '198.18.128.0/18', now: NOW })
  assert.equal(age.firstSeen, '2026-05-31')
  assert.equal(age.continuousDays, 163)
  assert.equal(age.originChangedDays, null)
})

test('parseRouteAge stops at a break and sees another origin on the same block', () => {
  const data = {
    by_origin: [
      { origin: '64500', prefixes: [{ prefix: '198.51.100.0/24', timelines: [{ starttime: '2024-01-01T00:00:00', endtime: '2026-10-01T23:59:59' }] }] },
      {
        origin: '3320',
        prefixes: [{
          prefix: '198.51.100.0/24',
          timelines: [
            { starttime: '2020-01-01T00:00:00', endtime: '2025-01-01T23:59:59' },
            { starttime: '2026-10-02T00:00:00', endtime: '2026-11-10T08:00:00' },
          ],
        }],
      },
    ],
  }
  const age = parseRouteAge(data, { origin: '3320', prefix: '198.51.100.0/24', now: NOW })
  assert.equal(age.firstSeen, '2026-10-02')
  assert.equal(age.continuousDays, 39)
  assert.equal(age.originChangedDays, 39)
  assert.equal(parseRouteAge({ by_origin: [] }, { origin: '1', prefix: '10.0.0.0/8', now: NOW }).continuousDays, null)
})

test('parseBgpToolsWhois reads the data line', () => {
  const text = [
    'AS      | IP               | BGP Prefix          | CC | Registry | Allocated  | AS Name',
    '51167   | 198.18.140.7    | 198.18.128.0/18     | DE | RIPE     | 2026-05-31 | Contabo GmbH',
  ].join('\n')
  assert.deepEqual(parseBgpToolsWhois(text), {
    asn: '51167', ip: '198.18.140.7', prefix: '198.18.128.0/18', cc: 'DE', registry: 'RIPE',
    allocated: '2026-05-31', asName: 'Contabo GmbH',
  })
  assert.equal(parseBgpToolsWhois('no data'), null)
})

test('only a real tag list counts as one: an error page is unknown, not "not listed"', () => {
  const list = Array.from({ length: 60 }, (_, i) => `AS${64500 + i},Example ${i}`).join('\n')
  assert.equal(isTagList({ status: 200, text: list }), true)
  assert.equal(isTagList({ status: 429, text: list }), false)
  assert.equal(isTagList({ status: 200, text: '<html>Too many requests</html>' }), false)
  assert.equal(isTagList({ error: 'connect ECONNREFUSED' }), false)
})

test('inTagList matches a whole ASN, not a prefix of one', () => {
  const csv = 'AS51167,Contabo GmbH\nAS24940,Hetzner Online GmbH'
  assert.equal(inTagList(csv, '51167'), true)
  assert.equal(inTagList(csv, 'AS24940'), true)
  assert.equal(inTagList(csv, '5116'), false)
})
