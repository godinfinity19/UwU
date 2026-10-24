/**
 * batch-core — the pure half of the Message Batches CLI.
 *
 * WHY THIS EXISTS
 * ---------------
 * A batch is validated by Anthropic only after the whole batch has run, so a
 * malformed request costs a round trip of up to 24 hours. Everything that can
 * be checked before sending is checked here, with no network and no file
 * system, so every rule has a test (`batch-core.test.mjs`).
 */

export const CUSTOM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,64}$/
export const MAX_REQUESTS_PER_BATCH = 100_000
export const MAX_BATCH_BYTES = 256 * 1024 * 1024
export const DEFAULTS = Object.freeze({ model: 'claude-sonnet-5-5', maxTokens: 2048, cacheTtl: '5m' })
export const EFFORT_LEVELS = Object.freeze(['low', 'medium', 'high', 'xhigh', 'max'])
export const CACHE_TTLS = Object.freeze(['5m', '1h'])

const MAX_PROBLEMS_SHOWN = 20
const PARAMS_REFUSED_IN_BATCHES = ['stream']
const USAGE_FIELDS = [
  'input_tokens',
  'output_tokens',
  'cache_read_input_tokens',
  'cache_creation_input_tokens',
]

/** Drops the byte-order mark Windows editors add and the trailing newline, so a cached prefix is only the text. */
export function cleanText(text) {
  return text.replace(/^\uFEFF/, '').trimEnd()
}

/** Parses JSONL (one object per line) or a JSON array into entries. */
export function parseEntries(text) {
  const trimmed = text.trim()
  if (trimmed === '') throw new Error('the input is empty')
  if (trimmed.startsWith('[')) {
    const value = JSON.parse(trimmed)
    if (!Array.isArray(value)) throw new Error('a JSON input must be an array of requests')
    return value
  }
  return trimmed.split(/\r?\n/).flatMap((line, index) => {
    if (line.trim() === '') return []
    try {
      return [JSON.parse(line)]
    } catch (error) {
      throw new Error(`line ${index + 1} is not valid JSON: ${error.message}`)
    }
  })
}

/**
 * Turns entries into batch requests. An entry is either `{ custom_id, params }`,
 * sent as written, or `{ custom_id?, prompt, system?, max_tokens?, model? }`,
 * completed from `options` (`model`, `maxTokens`, `system`, `cacheTtl`, `effort`).
 */
export function buildRequests(entries, options = {}) {
  const settings = { ...DEFAULTS, ...withoutUndefined(options) }
  if (settings.effort !== undefined && !EFFORT_LEVELS.includes(settings.effort)) {
    throw new Error(`effort must be one of ${EFFORT_LEVELS.join(', ')}`)
  }
  if (!CACHE_TTLS.includes(settings.cacheTtl)) {
    throw new Error(`cache TTL must be one of ${CACHE_TTLS.join(', ')}`)
  }
  return entries.map((entry, index) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new Error(`entry ${index + 1} is not an object`)
    }
    const customId = entry.custom_id ?? `req-${String(index + 1).padStart(6, '0')}`
    if (entry.params !== undefined) return { custom_id: customId, params: entry.params }
    if (typeof entry.prompt !== 'string' || entry.prompt.trim() === '') {
      throw new Error(`entry ${customId} needs a "prompt" or a "params" object`)
    }
    return { custom_id: customId, params: paramsFor(entry, settings) }
  })
}

function paramsFor(entry, settings) {
  const params = {
    model: entry.model ?? settings.model,
    max_tokens: entry.max_tokens ?? settings.maxTokens,
    messages: [{ role: 'user', content: entry.prompt }],
  }
  const system = systemBlocks(settings.system, entry.system, settings.cacheTtl)
  if (system.length > 0) params.system = system
  if (settings.effort !== undefined) params.output_config = { effort: settings.effort }
  return params
}

/** The shared text is identical in every request, so it is the cached prefix; an entry's own text follows it. */
function systemBlocks(shared, own, cacheTtl) {
  const blocks = []
  if (shared) blocks.push({ type: 'text', text: shared, cache_control: cacheControl(cacheTtl) })
  if (own) blocks.push({ type: 'text', text: own })
  return blocks
}

function cacheControl(ttl) {
  return ttl === '5m' ? { type: 'ephemeral' } : { type: 'ephemeral', ttl }
}

function withoutUndefined(object) {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined))
}

/** Lists what would make Anthropic reject the batch or a request in it; empty means send. */
export function validateRequests(requests) {
  const problems = []
  if (requests.length === 0) problems.push('there are no requests')
  if (requests.length > MAX_REQUESTS_PER_BATCH) {
    problems.push(`${requests.length} requests; a batch holds at most ${MAX_REQUESTS_PER_BATCH}, split the input`)
  }
  const seen = new Set()
  for (const request of requests) {
    problems.push(...requestProblems(request, seen))
    seen.add(request.custom_id)
  }
  const bytes = Buffer.byteLength(JSON.stringify({ requests }))
  if (bytes > MAX_BATCH_BYTES) {
    problems.push(`the batch is ${(bytes / 1024 / 1024).toFixed(1)} MB; the limit is 256 MB, split the input`)
  }
  return problems.length > MAX_PROBLEMS_SHOWN
    ? [...problems.slice(0, MAX_PROBLEMS_SHOWN), `…and ${problems.length - MAX_PROBLEMS_SHOWN} more`]
    : problems
}

function requestProblems({ custom_id: id, params }, seen) {
  const problems = []
  if (typeof id !== 'string' || !CUSTOM_ID_PATTERN.test(id)) {
    problems.push(`custom_id "${id}" must be 1-64 letters, digits, "-" or "_"`)
  } else if (seen.has(id)) {
    problems.push(`custom_id "${id}" is used twice; results are matched by it`)
  }
  if (params === null || typeof params !== 'object') return [...problems, `${id}: params is missing`]
  if (typeof params.model !== 'string' || params.model === '') problems.push(`${id}: params.model is missing`)
  if (!Number.isInteger(params.max_tokens) || params.max_tokens < 1) {
    problems.push(`${id}: params.max_tokens must be a whole number of at least 1`)
  }
  if (!Array.isArray(params.messages) || params.messages.length === 0) {
    problems.push(`${id}: params.messages is empty`)
  }
  for (const key of PARAMS_REFUSED_IN_BATCHES) {
    if (key in params) problems.push(`${id}: "${key}" is not allowed in a batch`)
  }
  return problems
}

/** Reads parsed result lines into one compact row per request, the counts, and the summed usage. */
export function summarizeResults(lines) {
  const counts = { succeeded: 0, errored: 0, canceled: 0, expired: 0 }
  const usage = Object.fromEntries(USAGE_FIELDS.map((field) => [field, 0]))
  const rows = lines.map(({ custom_id, result }) => {
    const type = result?.type ?? 'unknown'
    if (type in counts) counts[type] += 1
    if (type !== 'succeeded') return { custom_id, type, error: errorMessage(result) }
    const message = result.message ?? {}
    for (const field of USAGE_FIELDS) usage[field] += message.usage?.[field] ?? 0
    return { custom_id, type, stop_reason: message.stop_reason ?? null, text: textOf(message) }
  })
  return { counts, usage, rows }
}

function errorMessage(result) {
  return result?.error?.error?.message ?? result?.error?.message ?? null
}

function textOf(message) {
  return (message.content ?? [])
    .filter((block) => block.type === 'text')
    .map((block) => block.text)
    .join('')
}

/** The original requests whose result was not a success, ready to be submitted again. */
export function failedRequests(rows, requests) {
  const failed = new Set(rows.filter((row) => row.type !== 'succeeded').map((row) => row.custom_id))
  return requests.filter((request) => failed.has(request.custom_id))
}

/** One line per request, in the format `parseEntries` reads back. */
export function toJsonl(items) {
  return items.map((item) => JSON.stringify(item)).join('\n') + (items.length > 0 ? '\n' : '')
}
