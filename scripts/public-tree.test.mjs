// Run with `npm run memory:test`. The repository is public, so whatever is written here is read by strangers: this holds
// the rule of CLAUDE.md §8 that no server of ours is found from it, by its address or by the name its provider gives it.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { BlockList } from 'node:net'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const IPV4 = /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g
const PROVIDER_NAME = /\bvmi\d{6,}\b|\bvps-[0-9a-f]{8}\b/g

/** Networks no server is reached at from outside: private, shared, link-local, set aside for tests, multicast. */
const NOWHERE = new BlockList()
for (const network of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24',
  '192.0.2.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
]) {
  const [address, prefix] = network.split('/')
  NOWHERE.addSubnet(address, Number(prefix))
}

/** What the tree may name, and what each is. A server of ours is never added here. */
const KNOWN = new Set([
  '1.1.1.0', '1.1.1.1', '1.1.1.6', '8.8.8.8', // public resolvers and their network
  '93.184.216.34', '93.184.216.35', '157.240.1.35', // example.com and a platform, in the address tests
  '44.209.150.16', '44.210.162.163', '35.170.163.230', // where Make's own requests come from, in its research page
  '172.32.0.1', '198.0.0.0', '198.255.255.255', // the edges of a network, in the address tests
  '13.248.243.5', '76.223.105.230', // the registrar's own page, taken off our domain in July 2026
  '76.13.3.213', // the server that stopped in October 2026, in the records of its time
  '5.0.0.93', '17.6.1.166', // versions of a package and of an image
  'vmi1234567', 'vps-0a1b2c3d', // invented names, in the tests that read a provider's answer
])

/** A picture's numbers and a compressed file's bytes read like addresses, and say nothing a person can read. */
const isWritten = (file, text) => !file.endsWith('.svg') && !text.includes('\0')
const SELF = 'scripts/public-tree.test.mjs'

const serversNamedIn = (text) => [
  ...(text.match(IPV4) ?? []).filter((address) => !NOWHERE.check(address)),
  ...(text.match(PROVIDER_NAME) ?? []),
].filter((name) => !KNOWN.has(name))

test('a public address and a provider\'s name for a server are both seen', () => {
  assert.deepEqual(serversNamedIn('ssh root@9.9.9.9, or vmi7654321.contaboserver.net, or vps-9f8e7d6c.vps.ovh.net'), [
    '9.9.9.9',
    'vmi7654321',
    'vps-9f8e7d6c',
  ])
})

test('an inside address, one set aside for tests and a version are not servers', () => {
  assert.deepEqual(serversNamedIn('10.0.0.7 192.168.1.4 172.20.0.1 203.0.113.9 127.0.0.1 1.2.3 1.2.3.4.5'), [])
})

test('no file of the repository names a server of ours', () => {
  const tracked = execFileSync('git', ['ls-files', '--stage', '-z'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 2 ** 26 })
  // a link holds no text of its own: only files (mode 100…) are read
  const files = tracked.split('\0').filter((entry) => entry.startsWith('100')).map((entry) => entry.slice(entry.indexOf('\t') + 1))
  assert.notEqual(files.length, 0)
  const naming = files.filter((file) => {
    const text = readFileSync(join(ROOT, file), 'latin1')
    return file !== SELF && isWritten(file, text) && serversNamedIn(text).length > 0
  })
  // the files only: the address itself would be printed in a run's log, which is public too
  assert.deepEqual(naming, [])
})
