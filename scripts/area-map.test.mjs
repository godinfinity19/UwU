import { test } from 'node:test'
import assert from 'node:assert/strict'

import { judgeAreas } from './area-map.mjs'

/** One area's document, owning the paths given, a table row each. */
const area = (...rows) =>
  ['# An area', '', '## Where its code lives', '', '| Path | What |', '| --- | --- |', ...rows.map((paths) => `| ${paths} | what it is |`), '', '## What it touches', ''].join('\n')

const MAP = [
  '# Product principles',
  '',
  '## The areas',
  '',
  '| Area | Go there for | Why it stands alone |',
  '| --- | --- | --- |',
  '| [Engines](areas/ENGINES.md) | n8n | it is replaceable |',
  '| [Publishing](areas/PUBLISHING.md) | a platform | it cannot be taken back |',
  '',
  '| Area | Its document | Its code |',
  '| --- | --- | --- |',
  '| The media service | `addons/media/README.md` | `addons/media` |',
  '',
  '## Platform',
  '',
].join('\n')

/** A tree in which every folder has one owner and every document is on the map, with what a test changes laid over it. */
const tree = (changes = {}) => {
  const files = {
    'docs/PRODUCT.md': MAP,
    'docs/areas/ENGINES.md': area('`app/src/lib/engines`, `app/src/lib/live`'),
    'docs/areas/PUBLISHING.md': area('`app/src/lib/meta`', '`app/src/lib/live/publishing.ts`'),
    'addons/media/README.md': '# Media',
    'app/src/lib/engines/port.ts': '',
    'app/src/lib/live/health.ts': '',
    'app/src/lib/live/publishing.ts': '',
    'app/src/lib/meta/graph.ts': '',
    'app/src/lib/format.ts': '',
    ...changes,
  }
  const tracked = Object.keys(files).filter((path) => files[path] !== null)
  return { tracked, read: (path) => files[path] ?? null }
}

const titlesOf = (findings) => findings.map((finding) => finding.title)

test('a tree whose folders each have one owner has nothing to say, a file named inside a neighbour’s folder included', () => {
  assert.deepEqual(judgeAreas(tree()), [])
})

test('a path in a document’s table that left the tree is named with its document', () => {
  const found = judgeAreas(tree({ 'app/src/lib/meta/graph.ts': null }))
  assert.equal(found.length, 1)
  assert.equal(found[0].level, 'FAIL')
  assert.match(found[0].title, /docs\/areas\/PUBLISHING\.md/)
  assert.match(found[0].detail, /app\/src\/lib\/meta/)
})

test('a path two documents claim is named with both', () => {
  const found = judgeAreas(tree({ 'docs/areas/PUBLISHING.md': area('`app/src/lib/meta`, `app/src/lib/engines`') }))
  assert.equal(found.length, 1)
  assert.equal(found[0].level, 'FAIL')
  assert.match(found[0].detail, /app\/src\/lib\/engines: docs\/areas\/ENGINES\.md · docs\/areas\/PUBLISHING\.md/)
})

test('a folder that no document claims is named, and what a map row owns is claimed by it', () => {
  const found = judgeAreas(tree({ 'app/src/lib/weather/ask.ts': '', 'addons/media/server.py': '', 'addons/sound/server.py': '' }))
  assert.equal(found.length, 1)
  assert.equal(found[0].level, 'FAIL')
  assert.deepEqual(found[0].detail.split('\n'), ['addons/sound', 'app/src/lib/weather'])
})

test('a document the map does not link is named, and so is a link to a document that is not there', () => {
  const alone = judgeAreas(tree({ 'docs/areas/WEATHER.md': area('`app/src/lib/weather`'), 'app/src/lib/weather/ask.ts': '' }))
  assert.equal(alone.length, 1)
  assert.match(alone[0].detail, /docs\/areas\/WEATHER\.md/)

  const broken = judgeAreas(tree({ 'docs/PRODUCT.md': MAP.replace('n8n |', 'n8n, [Weather](areas/WEATHER.md) |') }))
  assert.equal(broken.length, 1)
  assert.match(broken[0].detail, /docs\/areas\/WEATHER\.md/)
})

test('a map without its section, and a document without its table, are said and not read as nothing to check', () => {
  assert.match(titlesOf(judgeAreas(tree({ 'docs/PRODUCT.md': '# Product principles' }))).join('\n'), /docs\/PRODUCT\.md/)
  assert.match(titlesOf(judgeAreas(tree({ 'docs/areas/ENGINES.md': '# Engines' }))).join('\n'), /docs\/areas\/ENGINES\.md/)
})
