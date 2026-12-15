import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { codeCommitsSince } from './memory-silence.mjs'

/** A throwaway repository on `main`, git run in it with a fixed author and no line-ending rewrite. */
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'memory-silence-'))
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd: dir, encoding: 'utf8' }).trim()
  const commit = (message, files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), text)
    }
    git('add', '-A')
    git('commit', '-q', '-m', message)
  }
  git('init', '-q', '-b', 'main')
  return { git, commit, run: (args) => git(...args), done: () => rmSync(dir, { recursive: true, force: true }) }
}

test('a merge of a pull request that touched no code counts nothing: the commits it brought are counted where they were made (CL-185)', () => {
  const r = repo()
  try {
    r.commit('base', { 'app/a.ts': '1', 'ISSUES.md': 'a' })
    r.git('checkout', '-q', '-b', 'feature')
    r.commit('feat: code', { 'app/a.ts': '2' })
    r.commit('docs: the record', { 'ISSUES.md': 'b' })
    r.git('checkout', '-q', 'main')
    r.git('merge', '-q', '--no-ff', '-m', 'Merge the code', 'feature')
    // the deploy of 7b0559c: a pull request whose only change outside the records is outside the code paths
    r.git('checkout', '-q', 'feature')
    r.commit('fix: a test outside the code paths, and the record', { 'addons/t.py': '1', 'ISSUES.md': 'c' })
    r.git('checkout', '-q', 'main')
    r.git('merge', '-q', '--no-ff', '-m', 'Merge no code', 'feature')
    assert.deepEqual(codeCommitsSince(r.run, 'ISSUES.md', ['app/']), [])
  } finally {
    r.done()
  }
})

test('counts the code commits made after the file was last touched, newest first, with their subjects', () => {
  const r = repo()
  try {
    r.commit('base', { 'app/a.ts': '1', 'ISSUES.md': 'a' })
    r.commit('feat: one', { 'app/a.ts': '2' })
    r.commit('docs: elsewhere', { 'docs/x.md': '1' })
    r.commit('feat: two', { 'app/b.ts': '1' })
    const listed = codeCommitsSince(r.run, 'ISSUES.md', ['app/'])
    assert.deepEqual(
      listed.map((line) => line.split(' ').slice(1).join(' ')),
      ['feat: two', 'feat: one'],
    )
  } finally {
    r.done()
  }
})

test('says nothing of a file no commit has touched', () => {
  const r = repo()
  try {
    r.commit('base', { 'app/a.ts': '1' })
    assert.equal(codeCommitsSince(r.run, 'NOTES.md', ['app/']), null)
  } finally {
    r.done()
  }
})
