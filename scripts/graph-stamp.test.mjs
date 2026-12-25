import { test } from 'node:test'
import assert from 'node:assert/strict'

import { graphedFiles, judgeGraph } from './graph-stamp.mjs'
import { REFUSAL, refusing, throwawayRepo } from './throwaway-repo.mjs'

test('the files `graphify update` reads are the code: TypeScript, JavaScript, Python, SQL, shell and JSON', () => {
  const code = [
    'app/src/app/_site/partners.ts',
    'app/src/app/(site)/partners/partners-view.tsx',
    'scripts/memory-check.mjs',
    'app/next.config.js',
    'addons/media/uwu_media/kinds/clips.py',
    'supabase/migrations/0025_publishing_snapchat_x_pinterest.sql',
    'app/scripts/ui-check-worker.sh',
    'app/package.json',
  ]
  assert.deepEqual(graphedFiles(code), code)
})

test('a commit of memory files, docs or pictures leaves nothing for `graphify update` to read', () => {
  // the records commit of the 496fab9 deploy, which the old check called one commit behind (ISSUES §3)
  assert.deepEqual(graphedFiles(['CHANGELOG.md', 'ISSUES.md', 'REMASTER-PLAN/SESSION-LOG.md', 'ROADMAP.md']), [])
  assert.deepEqual(graphedFiles(['docs/PRD.md', 'app/public/brand/partners/meshy.svg', 'app/public/brand/partners/hyper3d.png', 'scripts/hooks/pre-push']), [])
})

test('keeps the code files of a mixed change, in their order', () => {
  assert.deepEqual(graphedFiles(['ROADMAP.md', 'app/scripts/ui-check.mjs', 'docs/MASTER_OVERVIEW.md', 'app/src/app/_site/sections/Partners.tsx']), [
    'app/scripts/ui-check.mjs',
    'app/src/app/_site/sections/Partners.tsx',
  ])
})

test('a Rust-only change leaves the graph behind: `graphify update` reads `.rs` (V5, the Rust programs)', () => {
  // graphify 0.9.31 indexed a Rust function, then its renamed copy, in a probe repository (2026-12-20)
  assert.deepEqual(graphedFiles(['ops/src/main.rs']), ['ops/src/main.rs'])
  assert.deepEqual(graphedFiles(['ops/Cargo.toml', 'ops/README.md']), [])
})

/** A report stamped the way `graphify update .` stamps it. */
const stampedAt = (commit) => `# Graph Report\n\n- Built from commit: \`${commit}\`\n`

/** A repository of two commits: the graph is stamped at the first, and the second changes `change`. */
function graphedThenChanged(change) {
  const r = throwawayRepo('graph-stamp')
  r.commit('base', { 'app/a.ts': '1', 'ISSUES.md': 'a' })
  const built = r.git('rev-parse', 'HEAD')
  r.commit('then', change)
  return { r, report: stampedAt(built.slice(0, 8)) }
}

test('no report is a warning to build the graph', () => {
  assert.equal(judgeGraph(() => '', null)?.fix, 'graphify build .')
})

test('a report without its stamp is a warning to update it', () => {
  assert.equal(judgeGraph(() => '', '# Graph Report\n')?.title, 'Graphify — لا يمكن قراءة كوميت البناء')
})

test('a graph stamped at the commit checked out has nothing to say', () => {
  const { r } = graphedThenChanged({ 'app/b.ts': '1' })
  try {
    assert.equal(judgeGraph(r.run, stampedAt(r.git('rev-parse', '--short=8', 'HEAD'))), null)
  } finally {
    r.done()
  }
})

test('a graph stamped before commits of memory files alone has nothing to say (ISSUES §3)', () => {
  const { r, report } = graphedThenChanged({ 'ISSUES.md': 'b' })
  try {
    assert.equal(judgeGraph(r.run, report), null)
  } finally {
    r.done()
  }
})

test('a graph stamped before a code commit fails, naming the commits and the files it has not read', () => {
  const { r, report } = graphedThenChanged({ 'app/b.ts': '1', 'ISSUES.md': 'b' })
  try {
    const finding = judgeGraph(r.run, report)
    assert.deepEqual({ level: finding?.level, title: finding?.title }, { level: 'FAIL', title: 'Graphify متأخّر بـ1 كوميت' })
    assert.match(finding.detail, /1 ملف كود اتغيّر:\n\s+app\/b\.ts$/)
  } finally {
    r.done()
  }
})

test('a code file moved to a name that is no code is one the graph has not read', () => {
  const { r } = graphedThenChanged({ 'app/b.ts': 'the same words before and after\n' })
  try {
    const report = stampedAt(r.git('rev-parse', '--short=8', 'HEAD'))
    r.git('mv', 'app/b.ts', 'app/b.txt')
    r.commit('moved', {})
    assert.match(judgeGraph(r.run, report)?.detail ?? '', /app\/b\.ts/)
  } finally {
    r.done()
  }
})

test('a checkout older than the graph is a warning, not a failure: nothing was committed after it', () => {
  const { r } = graphedThenChanged({ 'app/b.ts': '1' })
  try {
    const report = stampedAt(r.git('rev-parse', '--short=8', 'HEAD'))
    r.git('checkout', '-q', 'HEAD~1')
    assert.deepEqual(judgeGraph(r.run, report)?.level, 'WARN')
  } finally {
    r.done()
  }
})

test('a graph stamped at a commit this repository lacks fails, in the words git refused it with', () => {
  const { r } = graphedThenChanged({ 'app/b.ts': '1' })
  try {
    const finding = judgeGraph(r.run, stampedAt('deadbeef'))
    assert.deepEqual({ level: finding?.level, title: finding?.title }, { level: 'FAIL', title: 'Graphify — كوميت البناء مش في الريبو ده' })
    assert.match(finding.detail, /Not a valid object name deadbeef/)
  } finally {
    r.done()
  }
})

test('git that could not name the commit checked out fails the gate, never "the graph is current" (W-227)', () => {
  const r = throwawayRepo('graph-stamp') // no commit yet: HEAD names nothing
  try {
    const finding = judgeGraph(r.run, stampedAt('abcdef12'))
    assert.equal(finding?.level, 'FAIL')
    assert.match(finding.detail, /ambiguous argument 'HEAD'/)
  } finally {
    r.done()
  }
})

test('git that could not compare the two snapshots fails the gate, never "no code changed" (W-227)', () => {
  const { r, report } = graphedThenChanged({ 'app/b.ts': '1' })
  try {
    const finding = judgeGraph(refusing(r.run, (args) => args[0] === 'diff'), report)
    assert.equal(finding?.level, 'FAIL')
    assert.match(finding.detail, new RegExp(REFUSAL.trim()))
  } finally {
    r.done()
  }
})

test('git that could not count the commits since the graph fails the gate, never "0 behind" (W-227)', () => {
  const { r, report } = graphedThenChanged({ 'app/b.ts': '1' })
  try {
    const finding = judgeGraph(refusing(r.run, (args) => args[0] === 'rev-list'), report)
    assert.equal(finding?.level, 'FAIL')
    assert.match(finding.detail, new RegExp(REFUSAL.trim()))
  } finally {
    r.done()
  }
})
