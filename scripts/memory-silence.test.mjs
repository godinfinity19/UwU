import { test } from 'node:test'
import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { codeCommitsSince, judgeDirtyTree, judgeSilence } from './memory-silence.mjs'
import { REFUSAL, refusing, throwawayRepo } from './throwaway-repo.mjs'

const repo = () => throwawayRepo('memory-silence')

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

/** A repository where the memory file was last touched before `count` code commits. */
function behindBy(count) {
  const r = repo()
  r.commit('base', { 'app/a.ts': '0', 'ISSUES.md': 'a' })
  for (let n = 1; n <= count; n += 1) r.commit(`feat: change ${n}`, { 'app/a.ts': String(n) })
  return r
}

test('a memory file no code commit has passed has nothing to say', () => {
  const r = behindBy(0)
  try {
    assert.equal(judgeSilence(r.run, 'ISSUES.md', 3, ['app/']), null)
  } finally {
    r.done()
  }
})

test('a memory file behind by as many code commits as it may be is a warning that counts them', () => {
  const r = behindBy(3)
  try {
    const finding = judgeSilence(r.run, 'ISSUES.md', 3, ['app/'])
    assert.deepEqual({ level: finding?.level, title: finding?.title }, { level: 'WARN', title: 'ISSUES.md متأخّر بـ3 كوميت كود' })
  } finally {
    r.done()
  }
})

test('a memory file behind by more fails, naming the five newest commits and counting the rest', () => {
  const r = behindBy(6)
  try {
    const finding = judgeSilence(r.run, 'ISSUES.md', 3, ['app/'])
    assert.equal(finding?.level, 'FAIL')
    const named = finding.detail.split('\n').slice(1, 6).map((line) => line.trim().split(' ').slice(1).join(' '))
    assert.deepEqual(named, ['feat: change 6', 'feat: change 5', 'feat: change 4', 'feat: change 3', 'feat: change 2'])
    assert.match(finding.detail, /… و1 غيرها$/)
  } finally {
    r.done()
  }
})

test('a memory file no commit has touched is a warning to track it', () => {
  const r = behindBy(1)
  try {
    const finding = judgeSilence(r.run, 'NOTES.md', 3, ['app/'])
    assert.deepEqual({ level: finding?.level, fix: finding?.fix }, { level: 'WARN', fix: 'تتبّعه: git add NOTES.md' })
  } finally {
    r.done()
  }
})

test('git that could not say when the file was last touched fails the gate in its own words, never "untouched" (W-227)', () => {
  const r = repo() // no commit yet: git refuses every read of the history
  try {
    const finding = judgeSilence(r.run, 'ISSUES.md', 3, ['app/'])
    assert.equal(finding?.level, 'FAIL')
    assert.match(finding.detail, /does not have any commits yet/)
  } finally {
    r.done()
  }
})

test('git that could not list the commits since the last touch fails the gate, never "nothing behind" (W-227)', () => {
  const r = behindBy(5)
  try {
    const run = refusing(r.run, (args) => args.includes('--no-merges'))
    const finding = judgeSilence(run, 'ISSUES.md', 3, ['app/'])
    assert.equal(finding?.level, 'FAIL')
    assert.match(finding.detail, new RegExp(REFUSAL.trim()))
  } finally {
    r.done()
  }
})

const MEMORY = ['ISSUES.md', 'CHANGELOG.md']

/** A repository with one code file and one memory file committed, and nothing else yet. */
function committedTree() {
  const r = repo()
  r.commit('base', { 'app/a.ts': '0', 'ISSUES.md': 'a', 'docs/x.md': 'a' })
  return r
}

/** Writes files into the working tree without staging them. */
const edit = (r, files) => {
  for (const [path, text] of Object.entries(files)) writeFileSync(join(r.dir, path), text)
}

test('a clean working tree has nothing to say', () => {
  const r = committedTree()
  try {
    assert.equal(judgeDirtyTree(r.run, ['app/'], MEMORY), null)
  } finally {
    r.done()
  }
})

test('one code file edited and nothing else is a warning that names it (BUG-65)', () => {
  const r = committedTree()
  try {
    edit(r, { 'app/a.ts': '1' })
    assert.equal(judgeDirtyTree(r.run, ['app/'], MEMORY)?.detail, '1 ملف: app/a.ts')
  } finally {
    r.done()
  }
})

test('a memory file edited beside the code answers it, wherever it sorts (BUG-65)', () => {
  const r = committedTree()
  try {
    edit(r, { 'ISSUES.md': 'b', 'app/a.ts': '1' })
    assert.equal(judgeDirtyTree(r.run, ['app/'], MEMORY), null)
  } finally {
    r.done()
  }
})

test('a new code file not yet added is code edited too', () => {
  const r = committedTree()
  try {
    edit(r, { 'app/new.ts': '1' })
    assert.equal(judgeDirtyTree(r.run, ['app/'], MEMORY)?.detail, '1 ملف: app/new.ts')
  } finally {
    r.done()
  }
})

test('files edited outside the code paths have nothing to say', () => {
  const r = committedTree()
  try {
    edit(r, { 'docs/x.md': 'b' })
    assert.equal(judgeDirtyTree(r.run, ['app/'], MEMORY), null)
  } finally {
    r.done()
  }
})

test('git that could not list either part of the working tree is a warning in its words, never a clean tree', () => {
  const r = committedTree()
  try {
    edit(r, { 'app/a.ts': '1' })
    const said = ['diff', 'ls-files'].map((read) => judgeDirtyTree(refusing(r.run, (args) => args[0] === read), ['app/'], MEMORY)?.detail)
    assert.deepEqual(said, [`git: ${REFUSAL.trim()}`, `git: ${REFUSAL.trim()}`])
  } finally {
    r.done()
  }
})
