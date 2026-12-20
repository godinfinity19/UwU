import { test } from 'node:test'
import assert from 'node:assert/strict'

import { graphedFiles } from './graph-stamp.mjs'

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
