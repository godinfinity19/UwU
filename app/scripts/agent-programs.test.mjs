// Run with `npm run deploy:test` (app/). The agent's programs a build carries, on real folders and real answers.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { currentProgram, keepPrograms, servedPrograms, unfitReason } from './agent-programs.mjs'

const digestOf = (bytes) => createHash('sha256').update(bytes).digest('hex')

/** The first bytes of a program for a machine, then the C library versions it asks for. */
function program({ magic = '\x7fELF\x02\x01', machine = 0x3e, versions = ['GLIBC_2.2.5', 'GLIBC_2.34'] } = {}) {
  const head = Buffer.alloc(64)
  head.write(magic, 'latin1')
  head.writeUInt16LE(machine, 18)
  return Buffer.concat([head, Buffer.from(`${versions.join('\0')}\0`)])
}

function folder(t) {
  const dir = mkdtempSync(join(tmpdir(), 'uwu-agent-programs-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return join(dir, 'agent')
}

/** A deployment that serves these paths under `/agent/`, each with a status and a body. */
async function deployment(t, paths) {
  const server = createServer((request, response) => {
    const { status, body } = paths[request.url] ?? { status: 404, body: 'not found' }
    response.writeHead(status).end(body)
  })
  await new Promise((ready) => server.listen(0, '127.0.0.1', ready))
  t.after(() => server.close())
  return `http://127.0.0.1:${server.address().port}`
}

test('a program is fit for a host only when it runs on the Ubuntu a server is ordered on', () => {
  assert.equal(unfitReason(program()), null)
  assert.equal(unfitReason(program({ versions: ['GLIBC_2.39', 'GLIBC_2.4'] })), null)
  assert.match(unfitReason(program({ versions: ['GLIBC_2.39', 'GLIBC_2.40'] })), /2\.40/)
  assert.match(unfitReason(program({ versions: ['GLIBC_3.0'] })), /3\.0/)
  assert.match(unfitReason(program({ machine: 0xb7 })), /x86-64/)
  assert.match(unfitReason(program({ magic: 'MZ' })), /x86-64/)
  assert.match(unfitReason(Buffer.from('#!')), /x86-64/)
})

test('a build keeps each program under its own digest, the first being the one a new host is given', (t) => {
  const dir = folder(t)
  const [one, two] = [Buffer.from('one'), Buffer.from('two')]
  keepPrograms(dir, [two, one, two])

  assert.equal(currentProgram(dir), digestOf(two))
  assert.deepEqual(readFileSync(join(dir, `uwu-agent-${digestOf(one)}`)), one)
  assert.deepEqual(readdirSync(dir).sort(), ['programs.json', `uwu-agent-${digestOf(one)}`, `uwu-agent-${digestOf(two)}`].sort())
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'programs.json'), 'utf8')), [digestOf(two), digestOf(one)])
})

test('a build keeps no more than three, and nothing a build before it left', (t) => {
  const dir = folder(t)
  keepPrograms(dir, [Buffer.from('gone')])
  keepPrograms(dir, ['a', 'b', 'c', 'd'].map((word) => Buffer.from(word)))
  assert.deepEqual(JSON.parse(readFileSync(join(dir, 'programs.json'), 'utf8')), ['a', 'b', 'c'].map(digestOf))
  assert.equal(readdirSync(dir).length, 4)
})

test('a checkout that built none carries none, and a list that is not ours stops the build', (t) => {
  const dir = folder(t)
  assert.equal(currentProgram(dir), null)
  keepPrograms(dir, [Buffer.from('one')])
  for (const list of ['{}', '[]', '["../one"]', 'not json']) {
    writeFileSync(join(dir, 'programs.json'), list)
    assert.throws(() => currentProgram(dir), list)
  }
})

test('the programs production serves are brought along, in its order', async (t) => {
  const [one, two] = [Buffer.from('one'), Buffer.from('two')]
  const origin = await deployment(t, {
    '/agent/programs.json': { status: 200, body: JSON.stringify([digestOf(two), digestOf(one)]) },
    [`/agent/uwu-agent-${digestOf(one)}`]: { status: 200, body: one },
    [`/agent/uwu-agent-${digestOf(two)}`]: { status: 200, body: two },
  })
  assert.deepEqual(await servedPrograms(origin), { programs: [two, one], trouble: [] })
})

test('a production that serves none yet is no trouble', async (t) => {
  assert.deepEqual(await servedPrograms(await deployment(t, {})), { programs: [], trouble: [] })
})

// production may be the very thing a deploy is sent to repair, so what cannot be brought is told and never stops it
test('what production cannot hand over whole is left out and told', async (t) => {
  const [one, two, three] = [Buffer.from('one'), Buffer.from('two'), Buffer.from('three')]
  const origin = await deployment(t, {
    '/agent/programs.json': { status: 200, body: JSON.stringify([one, two, three].map(digestOf)) },
    [`/agent/uwu-agent-${digestOf(one)}`]: { status: 200, body: 'another program' },
    [`/agent/uwu-agent-${digestOf(three)}`]: { status: 200, body: three },
  })
  const { programs, trouble } = await servedPrograms(origin)
  assert.deepEqual(programs, [three])
  assert.equal(trouble.length, 2)

  for (const [status, body, why] of [[500, 'broken', /answered 500/], [200, '<html>', /JSON/], [200, '["../../etc/passwd"]', /not a list of programs/]]) {
    const broken = await servedPrograms(await deployment(t, { '/agent/programs.json': { status, body } }))
    assert.deepEqual(broken.programs, [], body)
    assert.equal(broken.trouble.length, 1, body)
    assert.match(broken.trouble[0], why)
  }

  const closed = await servedPrograms('http://127.0.0.1:1')
  assert.deepEqual(closed.programs, [])
  assert.equal(closed.trouble.length, 1)
})
