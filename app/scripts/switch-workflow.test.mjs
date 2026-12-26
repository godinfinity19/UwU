// Run with `npm run deploy:test` (app/). The Switch workflow, read as GitHub reads it: who may run it, what it waits
// behind, and which step alone holds Cloudflare's token.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

// not a dependency of ours: OpenNext brings it, and the lockfile holds its version
import { parse } from 'yaml'

import { SETTINGS } from './switch-setting.mjs'

const read = (name) => parse(readFileSync(new URL(`../../.github/workflows/${name}`, import.meta.url), 'utf8'))
const workflow = read('switch.yml')
const deploy = read('deploy.yml')
const job = workflow.jobs.switch
const inputs = workflow.on.workflow_dispatch.inputs

test('it runs only when asked, on main, with the word typed', () => {
  assert.deepEqual(Object.keys(workflow.on), ['workflow_dispatch'])
  assert.equal(job.if, "github.ref == 'refs/heads/main' && inputs.confirm == 'switch'")
  assert.equal(inputs.confirm.required, true)
})

test('it offers the script’s settings and values and no others', () => {
  assert.deepEqual(inputs.setting.options, Object.keys(SETTINGS))
  assert.deepEqual(inputs.value.options, Object.values(SETTINGS).flat())
})

test('a drill is asked for by a box of its own, empty unless ticked, and the step hands the script what was asked', () => {
  assert.deepEqual([inputs.drill.type, inputs.drill.default, inputs.drill.required], ['boolean', false, false])
  const step = job.steps.find((one) => one.run === 'node scripts/switch-setting.mjs')
  const { SWITCH_SETTING, SWITCH_VALUE, SWITCH_DRILL } = step.env
  assert.deepEqual([SWITCH_SETTING, SWITCH_VALUE, SWITCH_DRILL], ['setting', 'value', 'drill'].map((name) => `\${{ inputs.${name} }}`))
})

test('it takes production’s turn, with the least rights and a time limit', () => {
  assert.equal(job.environment.name, 'production')
  assert.deepEqual(workflow.concurrency, deploy.concurrency)
  assert.equal(workflow.concurrency['cancel-in-progress'], false)
  assert.deepEqual(workflow.permissions, { contents: 'read' })
  assert.equal(job.permissions, undefined)
  assert.ok(job['timeout-minutes'] <= 15)
})

test('only the step that turns the setting is handed a secret', () => {
  const holds = (value) => JSON.stringify(value ?? null).includes('secrets.')
  const holding = job.steps.filter(holds)
  assert.deepEqual(holding.map((step) => step.run), ['node scripts/switch-setting.mjs'])
  assert.equal(holds({ ...job, steps: [] }), false)
  assert.equal(holds({ ...workflow, jobs: {} }), false)
})

test('every action is the Deploy’s own, pinned to a commit, and no input is written into a shell line', () => {
  const pinned = Object.values(deploy.jobs).flatMap((one) => one.steps.map((step) => step.uses))
  for (const step of job.steps) {
    if (step.uses) assert.ok(/@[0-9a-f]{40}$/.test(step.uses) && pinned.includes(step.uses), step.uses)
    assert.ok(!(step.run ?? '').includes('${{'), step.run)
  }
})
