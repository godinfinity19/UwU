// Run with `npm run deploy:test` (app/). What deploy/consumer.sh writes, hands on and takes back, with stand-ins for the
// database behind Docker and for the installer. The database's own functions it calls: app/src/test/sql/vault.test.ts.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('../deploy/consumer.sh', import.meta.url))
const ORGANIZATION = '11111111-1111-4111-8111-111111111111'
const PERSON = '22222222-2222-4222-8222-222222222222'
const ADDRESS = 'https://engine.example.com'
const TOKEN = /^([0-9a-f-]{36})\.([A-Za-z0-9_-]{43})$/

/** The database, as `docker exec … psql` answers it: every statement is kept, and three of them have an answer. */
const DOCKER = `#!/usr/bin/env bash
sql=$(cat)
printf '%s\\n----\\n' "$sql" >> "$WORK/statements"
case $sql in
  *engine_connections*) cat "$WORK/connections" ;;
  *'select id from public.vault_consumers'*) cat "$WORK/standing" ;;
  *vault_consumer_revoke*) [ "$(cat "$WORK/revokes")" = 0 ] || exit 3
    echo revoked ;;
  *vault_consumer_issue*) exit "$(cat "$WORK/refuses")" ;;
esac
`
const INSTALLER = `#!/usr/bin/env bash
echo 'the installer starts'
printf '%s\\n' "$@" > "$WORK/arguments"
cat > "$WORK/token"
exit "$(cat "$WORK/installs")"
`

/** One server for one test, whose engine has one connection, no consumer yet, and an installer that works. */
function server(t, given = {}) {
  const work = mkdtempSync(join(tmpdir(), 'uwu-vault-consumer-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const says = { connections: `${ORGANIZATION}|${PERSON}\n`, standing: '', refuses: '0', revokes: '0', installs: '0', ...given }
  for (const [name, text] of Object.entries(says)) writeFileSync(join(work, name), text)
  for (const folder of ['bin', 'runtime/vault/deploy', 'home/secrets']) mkdirSync(join(work, folder), { recursive: true })
  writeFileSync(join(work, 'home/secrets/inner.key'), 'made at install')
  writeFileSync(join(work, 'bin/docker'), DOCKER)
  chmodSync(join(work, 'bin/docker'), 0o755)
  writeFileSync(join(work, 'runtime/vault/deploy/install.sh'), INSTALLER)

  const kept = (name) => (existsSync(join(work, name)) ? readFileSync(join(work, name), 'utf8') : '')
  return {
    run: (...words) =>
      spawnSync('bash', [SCRIPT, ...words], {
        env: { PATH: `${join(work, 'bin')}:${process.env.PATH}`, WORK: work, UWU_VAULT_HOME: join(work, 'home') },
        encoding: 'utf8',
      }),
    issue(address = ADDRESS) {
      return this.run('issue', address, join(work, 'runtime'))
    },
    statements: () => kept('statements'),
    arguments: () => kept('arguments'),
    token: () => kept('token').trim(),
    withoutProgram: () => rmSync(join(work, 'home/secrets/inner.key')),
  }
}

const wrote = (at) => /vault_consumer_issue/.test(at.statements())

test('the database is given the digest alone, and the credential goes to the installer without being shown', (t) => {
  const at = server(t)
  const run = at.issue()
  assert.equal(run.status, 0, run.stderr)

  const [, consumer, secret] = TOKEN.exec(at.token()) ?? []
  assert.ok(secret, 'the installer was handed no credential')
  const digest = createHash('sha256').update(secret).digest('hex')
  assert.ok(at.statements().includes(`vault_consumer_issue('${consumer}', '${ORGANIZATION}', 'engine.example.com', 'server', '${digest}', '${PERSON}')`))
  for (const seen of [run.stdout, run.stderr, at.statements(), at.arguments()]) assert.ok(!seen.includes(secret))
  assert.match(run.stdout, new RegExp(`sudo ./consumer.sh revoke ${consumer}`))
})

test('the consumer and its right are written in one transaction, as the server role', (t) => {
  const at = server(t)
  at.issue()
  const written = at.statements().split('----\n').find((one) => one.includes('vault_consumer_issue'))
  assert.match(written, /^begin;\nset local role service_role;[\s\S]*vault_grant_issue\([\s\S]*'vault:\/\/media\/analyze', 1, 300, now\(\) \+ interval '90 days'[\s\S]*commit;\n$/)
})

for (const [how, given] of [
  ['no connection stands at the address', { connections: '' }],
  ['two organizations connected it', { connections: `${ORGANIZATION}|${PERSON}\n${PERSON}|${PERSON}\n` }],
  ['the engine has a consumer already', { standing: `${PERSON}\n` }],
]) {
  test(`nothing is written when ${how}`, (t) => {
    const at = server(t, given)
    assert.equal(at.issue().status, 1)
    assert.equal(wrote(at), false)
    assert.equal(at.token(), '')
  })
}

test('a standing consumer is named in the words that ask for it to be revoked', (t) => {
  const run = server(t, { standing: `${PERSON}\n${ORGANIZATION}\n` }).issue()
  assert.match(run.stderr, new RegExp(`has a consumer already: ${PERSON}, ${ORGANIZATION}\\b.*revoke it first`))
})

test('the consumer is named before the installer starts, so an install cut short leaves none unknown', (t) => {
  const at = server(t)
  const run = at.issue()
  const [, consumer] = TOKEN.exec(at.token())
  const named = run.stdout.indexOf(`sudo ./consumer.sh revoke ${consumer}`)
  assert.ok(named >= 0 && named < run.stdout.indexOf('the installer starts'), run.stdout)
})

test('a consumer that could not be taken back is said to be live, by its id', (t) => {
  const at = server(t, { installs: '1', revokes: '3' })
  const run = at.issue()
  assert.equal(run.status, 1)
  const [, consumer] = TOKEN.exec(at.token())
  assert.match(run.stderr, new RegExp(`the consumer is still live: ${consumer}`))
  assert.match(run.stderr, /did not take its credential/)
})

test('nothing is written before the program itself is installed', (t) => {
  const at = server(t)
  at.withoutProgram()
  assert.equal(at.issue().status, 1)
  assert.equal(at.statements(), '')
})

test('a database that refuses leaves the program without a credential', (t) => {
  const at = server(t, { refuses: '3' })
  assert.notEqual(at.issue().status, 0)
  assert.equal(at.token(), '')
})

test('an installer that fails takes the consumer back', (t) => {
  const at = server(t, { installs: '1' })
  const run = at.issue()
  assert.equal(run.status, 1)
  const [, consumer] = TOKEN.exec(at.token())
  assert.ok(at.statements().includes(`c.id = '${consumer}'`), 'the consumer was not revoked')
  assert.match(run.stderr, /the consumer is revoked/)
})

test('only an address of a host and a consumer of the right form reach the database', (t) => {
  const at = server(t)
  for (const address of ["https://a'; drop table x; --", 'http://engine.example.com']) assert.equal(at.issue(address).status, 1)
  assert.equal(at.run('revoke', "1' or true; --").status, 1)
  assert.equal(at.statements(), '')
})
