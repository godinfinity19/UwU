// Run with `npm run deploy:test` (app/). The repository is public (2026-12-29), so anybody may open a pull request on it:
// what the workflows start for, and what they may touch, is held here for every one of them.
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

// not a dependency of ours: OpenNext, which builds the Worker, brings it, and the lockfile holds its version
import { parse } from 'yaml'

const FOLDER = new URL('../../.github/workflows/', import.meta.url)
const workflows = readdirSync(FOLDER)
  .filter((file) => /\.ya?ml$/.test(file))
  .map((file) => ({ file, ...parse(readFileSync(new URL(file, FOLDER), 'utf8')) }))

const triggersOf = ({ on }) => (typeof on === 'string' ? [on] : Array.isArray(on) ? on : Object.keys(on))

test('a workflow starts by the hand of someone who may write here, never by a pull request', () => {
  assert.notEqual(workflows.length, 0)
  for (const workflow of workflows) assert.deepEqual(triggersOf(workflow), ['workflow_dispatch'], workflow.file)
})

test('a workflow reads the repository and may do nothing else to it', () => {
  for (const { file, permissions, jobs } of workflows) {
    assert.deepEqual(permissions, { contents: 'read' }, file)
    for (const [name, job] of Object.entries(jobs)) assert.equal(job.permissions, undefined, `${file}: ${name} asks for more than its workflow`)
  }
})

test('a job runs on a machine GitHub makes for it and throws away', () => {
  for (const { file, jobs } of workflows) {
    for (const [name, job] of Object.entries(jobs)) assert.match(String(job['runs-on']), /^ubuntu-(?:latest|\d{2}\.04)$/, `${file}: ${name}`)
  }
})
