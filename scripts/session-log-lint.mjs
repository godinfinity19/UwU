/**
 * session-log-lint — can the journal read every session block?
 *
 * WHY THIS EXISTS
 * ---------------
 * `REMASTER-PLAN/SESSION-LOG.md` feeds a journal kept outside this repository:
 * one fenced `yaml` block per session, in the shape the file's own header fixes.
 * Four of its first seven blocks are not valid YAML — a plain value holding
 * ": " (`rows: 1`, `ssl: { … }`) or starting with a backtick — and nobody
 * noticed for weeks, because nothing parsed them (ISSUES `W-26`). The file is
 * append-only, so those four stay exactly as written; this keeps every block
 * after them readable.
 *
 * No YAML parser: `memory-check` runs with no npm install, by design. So this
 * checks the fixed shape (`entries:` → `- kind:` → `what` / `why` / `evidence`)
 * and the ways a one-line plain value actually broke, which is all the shape
 * leaves room for. A value that needs ": " or a leading backtick goes in a
 * folded block (`why: >-` and the text on the lines below), as most do already.
 */

export const KINDS = ['decision', 'rejected', 'measurement', 'mistake', 'deviation']
export const FIELDS = ['what', 'why', 'evidence']

/**
 * Blocks written before this check existed. Append-only means they can neither
 * be fixed nor shift position, so a count is a stable way to name them.
 */
export const FROZEN_BLOCKS = 7

const ENTRY = /^ {2}- kind: (.*)$/
const FIELD = /^ {4}([a-z]+):(?: (.*))?$/
const CONTINUATION = /^ {6,}\S/
const COMMENT = /^\s*#/
const BLOCK_INDICATOR = /^[|>][+-]?$/
const DOUBLE_QUOTED = /^"(?:[^"\\]|\\.)*"$/
const SINGLE_QUOTED = /^'(?:[^']|'')*'$/
const STARTS_WITH_INDICATOR = /^(?:[`@%!&*[\]{}|>#,]|[-?:](?:\s|$))/

/**
 * What a YAML parser would refuse, or silently cut, in a one-line plain or
 * quoted value. Returns the reason, or null when the value reads as written.
 * @param {string} value the text after `key: `
 * @returns {string | null}
 */
export function scalarProblem(value) {
  if (value.startsWith('"')) return DOUBLE_QUOTED.test(value) ? null : 'text after the closing double quote'
  if (value.startsWith("'")) return SINGLE_QUOTED.test(value) ? null : 'text after the closing single quote'
  if (STARTS_WITH_INDICATOR.test(value)) return `starts with "${value[0]}", which YAML reads as syntax — quote it or fold it (>-)`
  if (/: |:$/.test(value)) return 'holds ": ", which YAML reads as a new key — fold it (>-) or quote it'
  if (/ #/.test(value)) return 'holds " #", which YAML reads as a comment and drops the rest'
  return null
}

const OPEN_FENCE = '```yaml'
const CLOSE_FENCE = '```'

/**
 * The fenced yaml blocks of the log, each with the `## ` heading above it.
 *
 * A block runs from its ```yaml line to the next line that is exactly ```. One
 * that meets the next heading, the next ```yaml or the end of the file first is
 * returned with `closed: false` — a reader that looks for the closing fence, as
 * this one did with a single regular expression, does not see it at all: two
 * blocks appended on 2026-10-24 without their fence went unread by this check
 * (ISSUES `ME-32`).
 * @param {string} text the whole file
 * @returns {{ heading: string, body: string, closed: boolean }[]}
 */
export function sessionBlocks(text) {
  const blocks = []
  let heading = ''
  /** @type {{ heading: string, lines: string[] } | null} */
  let open = null
  const finish = (closed) => {
    blocks.push({ heading: open.heading, body: open.lines.map((line) => `${line}\n`).join(''), closed })
    open = null
  }
  for (const line of text.split('\n')) {
    if (open) {
      if (line === CLOSE_FENCE) {
        finish(true)
        continue
      }
      if (!line.startsWith('## ') && line !== OPEN_FENCE) {
        open.lines.push(line)
        continue
      }
      finish(false)
    }
    if (line.startsWith('## ')) heading = line
    else if (line === OPEN_FENCE) open = { heading, lines: [] }
  }
  if (open) finish(false)
  return blocks
}

/**
 * Every reason one block cannot be read as the header's shape.
 * @param {string} body the text between the fences
 * @returns {string[]}
 */
export function lintBlock(body) {
  const problems = []
  const lines = body.replace(/\n$/, '').split('\n')
  const entries = []
  let entry = null
  let field = null

  if (lines.find((line) => line.trim() !== '') !== 'entries:') problems.push('the block does not start with "entries:"')

  lines.forEach((line, index) => {
    const where = `line ${index + 1}`
    if (line.trim() === '' || line === 'entries:' || COMMENT.test(line)) return
    const kind = line.match(ENTRY)
    if (kind) {
      if (!KINDS.includes(kind[1])) problems.push(`${where}: kind "${kind[1]}" is not one of ${KINDS.join(' · ')}`)
      entry = { line: index + 1, fields: new Map() }
      entries.push(entry)
      field = null
      return
    }
    const pair = line.match(FIELD)
    if (pair && entry) {
      const [, key, value = ''] = pair
      if (!FIELDS.includes(key)) problems.push(`${where}: "${key}" is not a field of an entry (${FIELDS.join(' · ')})`)
      const folded = BLOCK_INDICATOR.test(value)
      field = { key, folded, text: folded ? '' : value }
      entry.fields.set(key, field)
      const problem = folded || value === '' ? null : scalarProblem(value)
      if (problem) problems.push(`${where}: ${key} ${problem}`)
      return
    }
    if (CONTINUATION.test(line) && field) {
      field.text += ` ${line.trim()}`
      const problem = field.folded ? null : scalarProblem(line.trim())
      if (problem) problems.push(`${where}: ${field.key} ${problem}`)
      return
    }
    problems.push(`${where}: not part of the shape — "${line.slice(0, 60)}"`)
  })

  for (const { line, fields } of entries) {
    for (const key of FIELDS) {
      if (!fields.has(key)) problems.push(`entry at line ${line}: no ${key}`)
    }
    if (fields.has('why') && fields.get('why').text.trim() === '') problems.push(`entry at line ${line}: why is empty`)
  }
  if (!entries.length) problems.push('the block has no entries')
  return problems
}

export const UNCLOSED = 'the block has no closing fence (a line that is only ```) — nothing that looks for it can read the block'

/**
 * The blocks after the frozen ones that the journal could not read.
 * @param {string} text the whole file
 * @param {{ frozen?: number }} [options]
 * @returns {{ heading: string, problems: string[] }[]}
 */
export function lintSessionLog(text, { frozen = FROZEN_BLOCKS } = {}) {
  return sessionBlocks(text)
    .slice(frozen)
    .map(({ heading, body, closed }) => ({ heading, problems: [...(closed ? [] : [UNCLOSED]), ...lintBlock(body)] }))
    .filter(({ problems }) => problems.length > 0)
}
