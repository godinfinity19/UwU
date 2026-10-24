import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { FROZEN_BLOCKS, UNCLOSED, lintBlock, lintSessionLog, scalarProblem, sessionBlocks } from './session-log-lint.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const LOG = readFileSync(resolve(ROOT, 'REMASTER-PLAN/SESSION-LOG.md'), 'utf8')

const block = (...entryLines) => ['entries:', ...entryLines, ''].join('\n')
const entry = ({ kind = 'decision', what = 'Kept it.', why = 'Because it works.', evidence = 'a test' } = {}) => [
  `  - kind: ${kind}`,
  `    what: ${what}`,
  `    why: ${why}`,
  `    evidence: ${evidence}`,
]
const fenced = (heading, body) => `${heading}\n\n\`\`\`yaml\n${body}\`\`\`\n`

test('the log in the repository passes: every block after the frozen ones can be read', () => {
  assert.deepEqual(lintSessionLog(LOG), [])
  assert.ok(sessionBlocks(LOG).length > FROZEN_BLOCKS, 'the gate checks at least one block')
})

test('the frozen blocks are the ones a YAML parser refuses — four of the first seven, named by line', () => {
  const flagged = sessionBlocks(LOG)
    .slice(0, FROZEN_BLOCKS)
    .map(({ body }, index) => [index + 1, lintBlock(body).map((problem) => problem.split(':')[0])])
    .filter(([, problems]) => problems.length > 0)
  assert.deepEqual(flagged, [
    [3, ['line 41']],
    [4, ['line 44']],
    [6, ['line 10', 'line 29']],
    [7, ['line 103', 'line 108']],
  ])
})

test('a one-line value with ": " is a new key to a YAML parser', () => {
  assert.match(lintBlock(block(...entry({ what: 'Asserted rows: 1 for the call.' })))[0], /line 3: what holds ": "/)
  assert.match(scalarProblem('ends with a colon:'), /": "/)
})

test('a value starting with a backtick, a bracket or a dash-space is syntax', () => {
  for (const value of ['`pkill -f` killed the shell.', '[a, b] listed.', '{ a } listed.', '- a list item', '& anchor', '* alias', '| pipe']) {
    assert.match(scalarProblem(value), /starts with/, value)
  }
})

test('a quoted value must end at its closing quote', () => {
  assert.equal(scalarProblem('"The page said this" and more.'), 'text after the closing double quote')
  assert.equal(scalarProblem("'It said so' and more."), 'text after the closing single quote')
  assert.equal(scalarProblem('"Whole, with \\"escapes\\" inside."'), null)
  assert.equal(scalarProblem("'Whole, with ''doubled'' quotes.'"), null)
})

test('" #" would silently drop the rest of the line', () => {
  assert.match(scalarProblem('Fixed issue #12 and #13'), /comment/)
  assert.equal(scalarProblem('Fixed issue#12'), null)
})

test('plain words with colons and quotes inside are fine', () => {
  for (const value of ['A Supabase "Database error" was shown as "too easy".', 'Deploy run 40007119644 shipped d75c625.', 'Ratio 3:1, time 12:30, https://example.com/a?b=c.', 'Issue#12 is fine without a space.']) {
    assert.equal(scalarProblem(value), null, value)
  }
})

test('a folded value may hold anything, and its lines are not checked', () => {
  const body = block(
    '  - kind: mistake',
    '    what: Asserted a row count.',
    '    why: >-',
    '      `rows: 1` is what PGlite reports # for a SELECT: nothing.',
    '    evidence: tenancy.test.ts',
  )
  assert.deepEqual(lintBlock(body), [])
})

test('a plain value continued on the next line is checked there too', () => {
  const body = block('  - kind: decision', '    what: Kept the engine', '      with rows: 1 on the next line.', '    why: Reasons.', '    evidence: x')
  assert.deepEqual(lintBlock(body).map((problem) => problem.split(' holds')[0]), ['line 4: what'])
})

test('every entry carries what, why and evidence, and why is never empty', () => {
  const missing = block('  - kind: decision', '    what: Kept it.', '    evidence: x')
  assert.deepEqual(lintBlock(missing), ['entry at line 2: no why'])
  const empty = block('  - kind: decision', '    what: Kept it.', '    why: >-', '    evidence: x')
  assert.deepEqual(lintBlock(empty), ['entry at line 2: why is empty'])
})

test('a kind outside the five, a field outside the three, and a stray line are named', () => {
  const body = block(...entry({ kind: 'idea' }), '    owner: me', 'stray text')
  const problems = lintBlock(body)
  assert.match(problems[0], /kind "idea" is not one of/)
  assert.match(problems[1], /"owner" is not a field/)
  assert.match(problems[2], /not part of the shape/)
})

test('a block must open with entries: and hold at least one entry', () => {
  assert.deepEqual(lintBlock('items:\n'), ['the block does not start with "entries:"', 'line 1: not part of the shape — "items:"', 'the block has no entries'])
})

test('the gate reads only what comes after the frozen blocks, and names the heading', () => {
  const broken = fenced('## old', block(...entry({ what: 'rows: 1' })))
  const clean = fenced('## new', block(...entry()))
  const late = fenced('## newest', block(...entry({ why: '`ltr-num` misplaced.' })))
  const text = `# log\n\n${broken}\n${clean}\n${late}`
  assert.deepEqual(
    lintSessionLog(text, { frozen: 1 }).map(({ heading }) => heading),
    ['## newest'],
  )
  assert.deepEqual(lintSessionLog(text, { frozen: 3 }), [])
})

test('a block without its closing fence is named, and the blocks after it are still read', () => {
  const unclosed = `## lost\n\n\`\`\`yaml\n${block(...entry())}\n`
  const after = fenced('## next', block(...entry({ what: 'rows: 1' })))
  const text = `# log\n\n${unclosed}${after}`
  assert.deepEqual(
    sessionBlocks(text).map(({ heading, closed }) => [heading, closed]),
    [['## lost', false], ['## next', true]],
  )
  const problems = lintSessionLog(text, { frozen: 0 })
  assert.deepEqual(problems.map(({ heading }) => heading), ['## lost', '## next'])
  assert.deepEqual(problems[0].problems, [UNCLOSED])
  assert.match(problems[1].problems[0], /holds ": "/)
})

test('a block cut off by the end of the file is named too', () => {
  const text = `# log\n\n## last\n\n\`\`\`yaml\n${block(...entry())}`
  assert.deepEqual(lintSessionLog(text, { frozen: 0 }), [{ heading: '## last', problems: [UNCLOSED] }])
})
