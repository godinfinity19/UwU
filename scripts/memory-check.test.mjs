import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const GATE = resolve(dirname(fileURLToPath(import.meta.url)), 'memory-check.mjs')

/** What the gate prints when it reads this repository's files as the push does, with git pointed at no repository. */
function gateWithoutGit() {
  const nowhere = mkdtempSync(join(tmpdir(), 'no-git-'))
  try {
    return spawnSync(process.execPath, [GATE, '--strict'], {
      encoding: 'utf8',
      env: { ...process.env, GIT_DIR: join(nowhere, 'missing') },
    }).stdout
  } finally {
    rmSync(nowhere, { recursive: true, force: true })
  }
}

test('the gate where git cannot answer fails SILENCE for each memory file, never reads them as untouched (W-227)', () => {
  const printed = gateWithoutGit()
  const failed = ['ISSUES.md', 'CHANGELOG.md'].filter((file) => printed.includes(`FAIL  ${file} — git ماقالش الملف متأخّر ولا لأ`))
  assert.deepEqual(failed, ['ISSUES.md', 'CHANGELOG.md'])
})

test('the gate where git cannot answer never passes the graph in silence (W-227)', () => {
  // a clone without `graphify-out/` (CI's, ISSUES ME-3) is told there is no graph; one with it, that git could not say
  assert.match(gateWithoutGit(), /(FAIL|WARN) {2}Graphify — /)
})

test('the gate where git cannot answer never passes the areas in silence (W-227)', () => {
  assert.match(gateWithoutGit(), /FAIL {2}خريطة المناطق — git ماقالش/)
})
