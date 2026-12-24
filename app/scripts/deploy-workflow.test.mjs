// Run with `npm run deploy:test` (app/). The Deploy workflow, read as GitHub reads it: the UI checks are shared out
// whole, the deploy waits for all of them and for the gates, and what it publishes is what they looked at.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

// not a dependency of ours: OpenNext, which builds the Worker, brings it, and the lockfile holds its version
import { parse } from 'yaml'

const UI_CHECK = fileURLToPath(new URL('./ui-check.mjs', import.meta.url))
const workflow = parse(readFileSync(new URL('../../.github/workflows/deploy.yml', import.meta.url), 'utf8'))
const { jobs } = workflow

const stepsOf = (name) => jobs[name].steps
const runs = (step, command) => (step.run ?? '').includes(command)

/** The one job with a step that runs `command`, and where that step stands in it. */
function whereRuns(command) {
  const found = Object.keys(jobs).flatMap((name) => stepsOf(name).flatMap((step, at) => (runs(step, command) ? [{ name, step, at }] : [])))
  assert.equal(found.length, 1, `"${command}" is run ${found.length} times in deploy.yml`)
  return found[0]
}

const build = whereRuns('npm run cf:build')
const share = whereRuns('npm run ui:check:worker')
const deploy = whereRuns('npm run cf:deploy')
const needsOf = (name) => [jobs[name].needs ?? []].flat()

/** A job's `if`, answered as GitHub answers it: these conditions use only what the two languages share. */
function holds(condition, context) {
  const expression = String(condition).replace(/^\$\{\{|\}\}$/g, '')
  return Boolean(runInNewContext(expression, { cancelled: () => false, ...context }))
}

/** Every job of a matrix, as the values its axes take there. */
function matrixJobs({ include, exclude, ...axes }) {
  assert.equal(include ?? exclude, undefined, 'the shares are whole axes, so none is added or left out by hand')
  return Object.entries(axes).reduce((made, [axis, values]) => made.flatMap((one) => values.map((value) => ({ ...one, [axis]: value }))), [{}])
}

/** What the gate says it would look at with these settings: a line for each group in each language. */
function planOf(settings) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('UI_CHECK_')))
  const output = execFileSync(process.execPath, ['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', UI_CHECK], {
    env: { ...env, UI_CHECK_PLAN: '1', UI_CHECK_BUILD: 'none', ...settings },
    encoding: 'utf8',
    stdio: 'pipe',
    // a gate that took this for a real run would open a browser and look for a server
    timeout: 30_000,
  })
  return output.trim().split('\n').map((line) => line.trim())
}

test('the shares together are every group in every language, each once', () => {
  const whole = planOf({})
  assert.ok(whole.includes('pages en') && whole.includes('sheets ar'), whole.join(', '))

  // set anywhere else, or written before the command, another setting narrows the gate and nobody sees what it left out
  const picked = JSON.stringify({ env: workflow.env, jobs }).match(/UI_CHECK_\w+/g)
  assert.deepEqual(picked, ['UI_CHECK_ONLY', 'UI_CHECK_LOCALES'], 'a share picks groups and languages, nothing else')
  assert.equal(share.step.run, 'npm run ui:check:worker', 'the gate’s own failure is the step’s')
  assert.equal(share.step.if, undefined, 'every share runs the gate')

  const settings = share.step.env
  const shared = matrixJobs(jobs[share.name].strategy.matrix).flatMap((matrix) =>
    planOf(Object.fromEntries(Object.entries(settings).map(([name, value]) => [name, value.replace(/\$\{\{ matrix\.(\w+) \}\}/g, (_, axis) => matrix[axis])]))),
  )
  assert.deepEqual(shared.sort(), whole.sort())
})

test('a group or a language that does not exist is refused, never left out in silence', () => {
  for (const settings of [{ UI_CHECK_ONLY: 'menus,mneus' }, { UI_CHECK_LOCALES: 'en,fr' }]) {
    assert.throws(() => planOf({ ...settings }), (error) => /must be one or more of/.test(error.stderr))
  }
})

test('only `UI_CHECK_PLAN=1` plans: with any other value the run looks, so it is never clean for having looked at nothing', () => {
  // a browser that is not there: a run that looks fails on it, and a plan never asks for one
  const looking = { UI_CHECK_PLAN: '0', UI_CHECK_ONLY: 'menus', UI_CHECK_CHROME: 'no-such-browser' }
  assert.throws(() => planOf(looking), (error) => /no-such-browser/.test(error.stderr))
})

test('only `main` with the typed word starts anything, and no other job starts before that one', () => {
  const [first, ...others] = Object.keys(jobs)
  const starts = (ref, confirm) => holds(jobs[first].if, { github: { ref }, inputs: { confirm } })
  assert.equal(starts('refs/heads/main', 'deploy'), true)
  assert.equal(starts('refs/heads/main', 'yes'), false)
  assert.equal(starts('refs/heads/work', 'deploy'), false)
  for (const name of others) assert.ok(needsOf(name).includes(first), `${name} does not wait for ${first}`)
})

const RESULTS = ['success', 'failure', 'cancelled', 'skipped']

/** Every way the jobs before the deploy can end, with every answer to "did a page change?". */
function endings(names) {
  const results = names.reduce((made, name) => made.flatMap((one) => RESULTS.map((result) => ({ ...one, [name]: result }))), [{}])
  return results.flatMap((one) => ['true', 'false', ''].map((pages) => ({ results: one, pages })))
}

const needsWith = ({ results, pages }) => Object.fromEntries(Object.entries(results).map(([name, result]) => [name, { result, outputs: { pages } }]))

test('the deploy waits for every job, and runs only when each is clean', () => {
  const before = Object.keys(jobs).filter((name) => name !== deploy.name)
  assert.deepEqual(needsOf(deploy.name).sort(), before.sort())

  for (const ending of endings(before)) {
    const { [share.name]: checks, ...rest } = ending.results
    const clean = Object.values(rest).every((result) => result === 'success') && (checks === 'success' || (checks === 'skipped' && ending.pages === 'false'))
    assert.equal(holds(jobs[deploy.name].if, { needs: needsWith(ending) }), clean, JSON.stringify(ending))
    assert.equal(holds(jobs[deploy.name].if, { needs: needsWith(ending), cancelled: () => true }), false, 'a cancelled run deploys nothing')
  }
})

test('the shares are skipped only when no page changed, so a run without a deploy is never green', () => {
  const runsWith = (pages) => holds(jobs[share.name].if, { needs: { plan: { outputs: { pages } } } })
  assert.deepEqual(['true', 'false', ''].map(runsWith), [true, false, true])
  assert.equal(jobs[share.name].strategy['fail-fast'], false, 'a share that fails lets the others finish and say what they found')
})

test('no job and no step may fail and be passed over', () => {
  for (const [name, job] of Object.entries(jobs)) {
    for (const part of [job, ...job.steps]) assert.equal(part['continue-on-error'], undefined, `${name}: ${part.name ?? 'the job'}`)
  }
})

test('each job holds the secrets and the rights it needs, and only the deploy holds Cloudflare’s', () => {
  const secretsIn = (part) => {
    const text = JSON.stringify(part)
    const named = [...text.matchAll(/\bsecrets\.(\w+)/g)].map(([, name]) => name)
    assert.equal((text.match(/\bsecrets\b(?=[^{}]*\}\})/g) ?? []).length, named.length, 'a secret is asked for by its name')
    return [...new Set(named)].sort()
  }
  const { jobs: _jobs, ...shared } = workflow
  assert.deepEqual(secretsIn(shared), [])
  const held = Object.fromEntries(Object.entries(jobs).map(([name, job]) => [name, secretsIn(job)]).filter(([, names]) => names.length > 0))
  assert.deepEqual(held, {
    [build.name]: ['NEXT_PUBLIC_SUPABASE_ANON_KEY', 'NEXT_PUBLIC_SUPABASE_URL', 'SENTRY_AUTH_TOKEN'],
    [deploy.name]: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
  })

  assert.deepEqual(workflow.permissions, { contents: 'read' })
  for (const [name, job] of Object.entries(jobs)) {
    assert.equal(job.permissions, undefined, `${name} asks for rights of its own`)
    assert.equal(job.environment?.name, name === deploy.name ? 'production' : undefined, name)
  }
})

test('the Worker is built once, and the one that was checked is the one that ships', () => {
  const [upload, ...more] = Object.keys(jobs).flatMap((name) => stepsOf(name).flatMap((step, at) => (step.uses?.startsWith('actions/upload-artifact@') ? [{ name, step, at }] : [])))
  assert.deepEqual(more, [])
  assert.ok(upload.name === build.name && upload.at > build.at, 'the build is handed over by the job that made it')
  assert.deepEqual(upload.step.with.path.trim().split('\n'), ['app/.open-next', 'app/.next/BUILD_ID'])
  assert.equal(upload.step.with['include-hidden-files'], true, 'both folders begin with a dot')
  assert.equal(upload.step.with['if-no-files-found'], 'error')
  assert.equal(upload.step.with['retention-days'], 1)

  const output = `\${{ steps.${upload.step.id}.outputs.artifact-id }}`
  const [handed] = Object.entries(jobs[build.name].outputs).filter(([, value]) => value === output)
  assert.ok(handed, 'the build job hands on the id of what it uploaded')
  for (const { name, at } of [share, deploy]) {
    const downloads = stepsOf(name).flatMap((step, place) => (step.uses?.startsWith('actions/download-artifact@') ? [{ step, place }] : []))
    assert.equal(downloads.length, 1, name)
    assert.ok(needsOf(name).includes(build.name), `${name} does not wait for the build whose upload it takes`)
    // by id, which names one upload for good; its folder is the one the upload's two paths share
    assert.deepEqual(downloads[0].step.with, { 'artifact-ids': `\${{ needs.${build.name}.outputs.${handed[0]} }}`, path: 'app' }, name)
    assert.ok(downloads[0].place < at, `${name} takes the build before it uses it`)
    for (const step of stepsOf(name)) assert.doesNotMatch(step.run ?? '', /(?:cf:|next |run |opennextjs-cloudflare )build\b/, `${name} builds nothing`)
  }
})
