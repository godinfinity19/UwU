// Run with `npm run deploy:test` (app/). What deploy/install.sh keeps in `.env` from one run to the next, with stand-ins
// for Docker and for what only root may do. With the real ones: rehearsal/run.sh.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const INSTALLER = fileURLToPath(new URL('../deploy/install.sh', import.meta.url))
const RUNTIME = fileURLToPath(new URL('../../', import.meta.url))
const STAND_INS = {
  docker: 'exit 0',
  curl: 'exit 0',
  chown: 'exit 0',
  // `install -d` is asked for folders alone, the last word of each call
  install: 'mkdir -p "${@: -1}"',
}

/** A server of its own for one test: its folder, and the installer run on it with the settings given. */
function server(t) {
  const work = mkdtempSync(join(tmpdir(), 'uwu-vault-install-'))
  t.after(() => rmSync(work, { recursive: true, force: true }))
  const bin = join(work, 'bin')
  mkdirSync(bin)
  for (const [name, body] of Object.entries(STAND_INS)) {
    writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`)
    chmodSync(join(bin, name), 0o755)
  }
  const home = join(work, 'home')
  const env = { PATH: `${bin}:${process.env.PATH}`, UWU_VAULT_HOME: home }
  return {
    env: join(home, '.env'),
    install(given = {}, company = []) {
      const run = spawnSync('bash', [INSTALLER, RUNTIME, ...company], { env: { ...env, ...given }, input: '', encoding: 'utf8' })
      assert.equal(run.status, 0, run.stderr)
    },
  }
}

const imageLines = (file) => readFileSync(file, 'utf8').split('\n').filter((line) => line.startsWith('UWU_VAULT_IMAGE='))

test('no image name is kept that nobody gave, so a later version builds under its own', (t) => {
  const at = server(t)
  at.install()
  at.install()
  assert.deepEqual(imageLines(at.env), [])
})

test('a name that was given is kept by the runs after it', (t) => {
  const at = server(t)
  at.install({ UWU_VAULT_IMAGE: 'uwu-vault:mine' })
  at.install()
  assert.deepEqual(imageLines(at.env), ['UWU_VAULT_IMAGE=uwu-vault:mine'])
})

test('.env is written beside itself and moved over, never written in place', (t) => {
  const at = server(t)
  at.install()
  const before = `${at.env}.before`
  linkSync(at.env, before)
  const first = readFileSync(before, 'utf8')

  at.install({}, ['https://company.example'])

  // a second name of the old file keeps the old words only if the new ones went into a new file
  assert.equal(readFileSync(before, 'utf8'), first)
  assert.match(readFileSync(at.env, 'utf8'), /^UWU_VAULT_COMPANY=https:\/\/company\.example$/m)
})
