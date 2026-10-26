#!/usr/bin/env node
/**
 * batch — send many independent prompts through Anthropic's Message Batches API.
 *
 * WHY THIS EXISTS
 * ---------------
 * A batch costs half of the same calls made one by one, runs outside the normal
 * rate limits, and usually ends within an hour (24 hours at most). This wraps
 * the four HTTP calls (create, retrieve, results, cancel) with the checks of
 * `batch-core.mjs`, and keeps a copy of every submitted request so the ones
 * that fail can be sent again. No dependencies: Node 22's fetch is enough.
 *
 * State lives in `.batch/` under the working directory (gitignored): it holds
 * prompts and model output, so it never enters the repository.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { parseArgs } from 'node:util'

import {
  buildRequests,
  cleanText,
  failedRequests,
  parseEntries,
  summarizeResults,
  toJsonl,
  validateRequests,
} from './batch-core.mjs'

const API = 'https://api.anthropic.com/v1/messages/batches'
const API_VERSION = '2023-06-01'
const STATE_DIR = '.batch'
const SECOND = 1000

const USAGE = `Usage: node batch.mjs <command> [options]

  submit <file>     Create a batch from JSONL or a JSON array (see SKILL.md)
      --model <id>          Model for "prompt" entries (default claude-sonnet-5-5)
      --max-tokens <n>      max_tokens for "prompt" entries (default 2048)
      --system <file>       Shared instructions, sent as the cached system prefix
      --cache-ttl <5m|1h>   Lifetime of that cache entry (default 5m)
      --effort <level>      low | medium | high | xhigh | max
      --beta <names>        anthropic-beta header, comma-separated
      --dry-run             Check and preview, send nothing
  status <id>       Show progress and counts
  wait <id>         Poll until the batch ends  [--interval <s>=60] [--timeout <s>=86400]
  results <id>      Download results to .batch/  [--beta <names>]
  cancel <id>       Stop a batch that is still running
  list              Recent batches  [--limit <n>=20]

Needs ANTHROPIC_BATCH_API_KEY (or ANTHROPIC_API_KEY) in the environment.`

const OPTIONS = {
  model: { type: 'string' },
  'max-tokens': { type: 'string' },
  system: { type: 'string' },
  'cache-ttl': { type: 'string' },
  effort: { type: 'string' },
  beta: { type: 'string' },
  'dry-run': { type: 'boolean' },
  interval: { type: 'string' },
  timeout: { type: 'string' },
  limit: { type: 'string' },
  help: { type: 'boolean', short: 'h' },
}

function fail(message) {
  console.error(`batch: ${message}`)
  process.exit(1)
}

function apiKey() {
  /* A name of its own: Claude Code and other agents sign in with ANTHROPIC_API_KEY when it is set,
     so putting the batch key there would move their sign-in and their billing to it. */
  const key = process.env.ANTHROPIC_BATCH_API_KEY || process.env.ANTHROPIC_API_KEY
  if (!key) {
    fail('ANTHROPIC_BATCH_API_KEY is not set. Create a key in the Claude Console and set it as a user environment variable under that name; the key OpenCode stores is not visible to scripts.')
  }
  return key
}

async function call(target, { method = 'GET', body, beta } = {}) {
  const headers = { 'x-api-key': apiKey(), 'anthropic-version': API_VERSION }
  if (body !== undefined) headers['content-type'] = 'application/json'
  if (beta) headers['anthropic-beta'] = beta
  const url = target.startsWith('https://') ? target : `${API}${target}`
  const response = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await response.text()
  if (!response.ok) fail(`${method} ${url} answered ${response.status}: ${apiError(text)}`)
  return text
}

function apiError(text) {
  try {
    const parsed = JSON.parse(text)
    return parsed.error?.message ?? text
  } catch {
    return text.slice(0, 500)
  }
}

function positiveNumber(value, name, fallback) {
  if (value === undefined) return fallback
  const number = Number(value)
  if (!Number.isFinite(number) || number <= 0) fail(`--${name} must be a positive number`)
  return number
}

function progressLine(batch) {
  const c = batch.request_counts
  return `${batch.id} ${batch.processing_status} · processing ${c.processing} · succeeded ${c.succeeded} · errored ${c.errored} · canceled ${c.canceled} · expired ${c.expired}`
}

async function submit(file, values) {
  if (!file) fail('submit needs an input file')
  const entries = parseEntries(await readFile(file, 'utf8'))
  const requests = buildRequests(entries, {
    model: values.model,
    maxTokens: values['max-tokens'] === undefined ? undefined : positiveNumber(values['max-tokens'], 'max-tokens'),
    system: values.system === undefined ? undefined : cleanText(await readFile(values.system, 'utf8')),
    cacheTtl: values['cache-ttl'],
    effort: values.effort,
  })
  const problems = validateRequests(requests)
  if (problems.length > 0) fail(`the batch would be rejected:\n  - ${problems.join('\n  - ')}`)
  const models = [...new Set(requests.map((request) => request.params.model))]
  console.log(`${requests.length} requests · models: ${models.join(', ')}`)
  if (values['dry-run']) {
    console.log(`dry run, nothing sent. First request:\n${JSON.stringify(requests[0], null, 2).slice(0, 1500)}`)
    return
  }
  const batch = JSON.parse(await call('', { method: 'POST', body: { requests }, beta: values.beta }))
  await mkdir(STATE_DIR, { recursive: true })
  await writeFile(join(STATE_DIR, `${batch.id}.requests.jsonl`), toJsonl(requests))
  const manifest = { id: batch.id, input: file, models, count: requests.length, created_at: batch.created_at, expires_at: batch.expires_at, beta: values.beta ?? null }
  await writeFile(join(STATE_DIR, `${batch.id}.json`), `${JSON.stringify(manifest, null, 2)}\n`)
  console.log(`${progressLine(batch)}\nnext: node batch.mjs wait ${batch.id}  then  node batch.mjs results ${batch.id}`)
}

async function retrieve(id) {
  if (!id) fail('a batch id is needed')
  return JSON.parse(await call(`/${id}`))
}

async function wait(id, values) {
  const interval = positiveNumber(values.interval, 'interval', 60) * SECOND
  const deadline = Date.now() + positiveNumber(values.timeout, 'timeout', 86_400) * SECOND
  for (;;) {
    const batch = await retrieve(id)
    console.log(`${new Date().toISOString()} ${progressLine(batch)}`)
    if (batch.processing_status === 'ended') return
    if (Date.now() + interval > deadline) fail(`still ${batch.processing_status} at the timeout; run wait again later`)
    await new Promise((done) => setTimeout(done, interval))
  }
}

async function results(id, values) {
  const batch = await retrieve(id)
  if (batch.processing_status !== 'ended' || !batch.results_url) fail(`not ended yet: ${progressLine(batch)}`)
  const raw = await call(batch.results_url, { beta: values.beta })
  const { counts, usage, rows } = summarizeResults(parseEntries(raw))
  await mkdir(STATE_DIR, { recursive: true })
  await writeFile(join(STATE_DIR, `${id}.results.jsonl`), raw.endsWith('\n') ? raw : `${raw}\n`)
  await writeFile(join(STATE_DIR, `${id}.outputs.jsonl`), toJsonl(rows))
  console.log(`succeeded ${counts.succeeded} · errored ${counts.errored} · canceled ${counts.canceled} · expired ${counts.expired}`)
  console.log(`usage (billed at the batch rate, half of standard): ${JSON.stringify(usage)}`)
  console.log(`outputs: ${join(STATE_DIR, `${id}.outputs.jsonl`)}  (custom_id, type, stop_reason, text)`)
  const paused = rows.filter((row) => row.stop_reason === 'pause_turn').length
  if (paused > 0) console.log(`${paused} stopped with pause_turn: their turn is unfinished, continue it as the server-tools docs describe`)
  await writeRetryFile(id, rows)
}

async function writeRetryFile(id, rows) {
  if (rows.every((row) => row.type === 'succeeded')) return
  let requests
  try {
    requests = parseEntries(await readFile(join(STATE_DIR, `${id}.requests.jsonl`), 'utf8'))
  } catch {
    console.log('no local copy of the requests, so no retry file; the failed ids are in the outputs file')
    return
  }
  const retry = join(STATE_DIR, `${id}.failed.jsonl`)
  await writeFile(retry, toJsonl(failedRequests(rows, requests)))
  console.log(`to resubmit what did not succeed: node batch.mjs submit ${retry}`)
}

async function main() {
  const { values, positionals } = parseArgs({ args: process.argv.slice(2), options: OPTIONS, allowPositionals: true })
  const [command, argument] = positionals
  if (values.help || !command) return console.log(USAGE)
  if (command === 'submit') return submit(argument, values)
  if (command === 'status') return console.log(progressLine(await retrieve(argument)))
  if (command === 'wait') return wait(argument, values)
  if (command === 'results') return results(argument, values)
  if (command === 'cancel') {
    if (!argument) fail('a batch id is needed')
    return console.log(progressLine(JSON.parse(await call(`/${argument}/cancel`, { method: 'POST' }))))
  }
  if (command === 'list') {
    const limit = positiveNumber(values.limit, 'limit', 20)
    const page = JSON.parse(await call(`?limit=${limit}`))
    return page.data.forEach((batch) => console.log(`${batch.created_at} ${progressLine(batch)}`))
  }
  fail(`unknown command "${command}"\n\n${USAGE}`)
}

main().catch((error) => fail(error.message))
