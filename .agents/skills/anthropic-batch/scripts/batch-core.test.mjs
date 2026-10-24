import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import {
  DEFAULTS,
  MAX_REQUESTS_PER_BATCH,
  buildRequests,
  cleanText,
  failedRequests,
  parseEntries,
  summarizeResults,
  toJsonl,
  validateRequests,
} from './batch-core.mjs'

const request = (custom_id, params = {}) => ({
  custom_id,
  params: { model: 'claude-haiku-5-5', max_tokens: 16, messages: [{ role: 'user', content: 'hi' }], ...params },
})
const succeeded = (custom_id, text, usage = { input_tokens: 10, output_tokens: 5 }) => ({
  custom_id,
  result: { type: 'succeeded', message: { stop_reason: 'end_turn', content: [{ type: 'text', text }], usage } },
})

test('JSONL and a JSON array read into the same entries; blank lines are skipped', () => {
  const jsonl = '{"prompt":"a"}\n\n{"prompt":"b"}\r\n'
  assert.deepEqual(parseEntries(jsonl), [{ prompt: 'a' }, { prompt: 'b' }])
  assert.deepEqual(parseEntries('[{"prompt":"a"},{"prompt":"b"}]'), [{ prompt: 'a' }, { prompt: 'b' }])
})

test('a file saved by a Windows editor loses its byte-order mark and trailing newline, nothing else', () => {
  assert.equal(cleanText('\uFEFFTranslate UI strings.\r\n'), 'Translate UI strings.')
  assert.equal(cleanText('  keep leading space\n\nand inner lines'), '  keep leading space\n\nand inner lines')
})

test('a broken line is named by its number, and an empty input is refused', () => {
  assert.throws(() => parseEntries('{"prompt":"a"}\n{nope'), /line 2 is not valid JSON/)
  assert.throws(() => parseEntries('   \n'), /empty/)
})

test('a prompt entry gets the defaults, a numbered id, and no system or effort unless asked', () => {
  const [built] = buildRequests([{ prompt: 'Summarise.' }])
  assert.equal(built.custom_id, 'req-000001')
  assert.deepEqual(built.params, {
    model: DEFAULTS.model,
    max_tokens: DEFAULTS.maxTokens,
    messages: [{ role: 'user', content: 'Summarise.' }],
  })
})

test('the shared system text is the cached prefix and an entry system text follows it uncached', () => {
  const [built] = buildRequests([{ custom_id: 'x', prompt: 'p', system: 'own' }], { system: 'shared', cacheTtl: '1h' })
  assert.deepEqual(built.params.system, [
    { type: 'text', text: 'shared', cache_control: { type: 'ephemeral', ttl: '1h' } },
    { type: 'text', text: 'own' },
  ])
  const [fiveMinutes] = buildRequests([{ prompt: 'p' }], { system: 'shared' })
  assert.deepEqual(fiveMinutes.params.system[0].cache_control, { type: 'ephemeral' })
})

test('effort lands in output_config, and an unknown effort or TTL is refused before anything is sent', () => {
  const [built] = buildRequests([{ prompt: 'p' }], { effort: 'low' })
  assert.deepEqual(built.params.output_config, { effort: 'low' })
  assert.throws(() => buildRequests([{ prompt: 'p' }], { effort: 'extreme' }), /effort must be one of/)
  assert.throws(() => buildRequests([{ prompt: 'p' }], { cacheTtl: '2h' }), /cache TTL/)
})

test('a params entry is sent exactly as written, and an entry with neither prompt nor params is refused', () => {
  const params = { model: 'claude-opus-5-5', max_tokens: 9, messages: [{ role: 'user', content: 'x' }] }
  assert.deepEqual(buildRequests([{ custom_id: 'full', params }]), [{ custom_id: 'full', params }])
  assert.throws(() => buildRequests([{ custom_id: 'empty' }]), /needs a "prompt" or a "params"/)
  assert.throws(() => buildRequests(['text']), /entry 1 is not an object/)
})

test('a valid batch has no problems', () => {
  assert.deepEqual(validateRequests([request('a'), request('b')]), [])
})

test('bad and repeated ids, zero max_tokens, empty messages and stream are all reported', () => {
  const problems = validateRequests([
    request('ok'),
    request('ok'),
    request('has space'),
    request('zero', { max_tokens: 0 }),
    request('none', { messages: [] }),
    request('streamed', { stream: true }),
  ])
  assert.equal(problems.length, 5)
  assert.match(problems.join('\n'), /"ok" is used twice/)
  assert.match(problems.join('\n'), /"has space" must be 1-64/)
  assert.match(problems.join('\n'), /zero: params.max_tokens/)
  assert.match(problems.join('\n'), /none: params.messages is empty/)
  assert.match(problems.join('\n'), /streamed: "stream" is not allowed/)
})

test('an empty batch and one over the request limit are refused, and a long list of problems is cut', () => {
  assert.deepEqual(validateRequests([]), ['there are no requests'])
  const tooMany = Array.from({ length: MAX_REQUESTS_PER_BATCH + 1 }, (_, index) => request(`r${index}`))
  assert.match(validateRequests(tooMany)[0], /at most 100000/)
  const allBad = Array.from({ length: 30 }, () => request('bad id'))
  const problems = validateRequests(allBad)
  assert.equal(problems.length, 21)
  assert.match(problems.at(-1), /and \d+ more/)
})

test('results are counted, usage is summed, text is joined, and errors keep their message', () => {
  const lines = [
    succeeded('a', 'one', { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 100 }),
    succeeded('b', 'two', { input_tokens: 1, output_tokens: 2 }),
    { custom_id: 'c', result: { type: 'errored', error: { type: 'error', error: { type: 'invalid_request_error', message: 'bad model' } } } },
    { custom_id: 'd', result: { type: 'expired' } },
  ]
  const { counts, usage, rows } = summarizeResults(lines)
  assert.deepEqual(counts, { succeeded: 2, errored: 1, canceled: 0, expired: 1 })
  assert.deepEqual(usage, { input_tokens: 11, output_tokens: 7, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 })
  assert.deepEqual(rows[0], { custom_id: 'a', type: 'succeeded', stop_reason: 'end_turn', text: 'one' })
  assert.deepEqual(rows[2], { custom_id: 'c', type: 'errored', error: 'bad model' })
  assert.deepEqual(rows[3], { custom_id: 'd', type: 'expired', error: null })
})

test('only the requests that did not succeed are offered again, and they read back as entries', () => {
  const requests = [request('a'), request('b'), request('c')]
  const rows = [
    { custom_id: 'a', type: 'succeeded' },
    { custom_id: 'b', type: 'errored' },
    { custom_id: 'c', type: 'expired' },
  ]
  const retry = failedRequests(rows, requests)
  assert.deepEqual(retry.map((item) => item.custom_id), ['b', 'c'])
  assert.deepEqual(parseEntries(toJsonl(retry)), retry)
  assert.equal(toJsonl([]), '')
})
