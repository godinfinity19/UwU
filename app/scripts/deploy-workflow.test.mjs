// Run with `npm run deploy:test` (app/). The Deploy workflow, read as GitHub reads it: the UI checks are shared out
// whole, the deploy waits for all of them and for the gates, and what it publishes is what they looked at.
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'

// not a dependency of ours: OpenNext, which builds the Worker, brings it, and the lockfile holds its version
import { parse } from 'yaml'

import { SYSTEM_IMAGE } from '../src/lib/contabo/products.ts'
import { withoutGit } from './git-env.mjs'

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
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
const units = whereRuns('npm test --')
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

test('the unit tests are shared out whole, a part a runner', () => {
  // the last number is the matrix's own size, so a runner more or less can leave no part out
  assert.equal(units.step.run, 'npm test -- --shard=${{ matrix.part }}/${{ strategy.job-total }}')
  assert.equal(units.step.if, undefined, 'every part runs')
  const parts = matrixJobs(jobs[units.name].strategy.matrix).map(({ part }) => part)
  assert.deepEqual(parts, parts.map((_, at) => at + 1))
  assert.equal(jobs[units.name].strategy['fail-fast'], false, 'a part that fails lets the other say what it found')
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

test('every job ends by a limit of its own, and the slowest way through fits what the owner allowed', () => {
  const ALLOWED_MINUTES = 75
  // GitHub's own limit is six hours, so a job that names none holds the deploy's turn all that time
  const limitOf = (name) => jobs[name]['timeout-minutes'] ?? 360
  const endsBy = (name) => limitOf(name) + Math.max(0, ...needsOf(name).map(endsBy))
  for (const name of Object.keys(jobs)) assert.ok(endsBy(name) <= ALLOWED_MINUTES, `${name} may end after ${endsBy(name)} minutes`)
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
    // the error tracker's alone: where the database lives is a setting of the running site, never of a build
    [build.name]: ['SENTRY_AUTH_TOKEN'],
    [deploy.name]: ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN'],
  })

  assert.deepEqual(workflow.permissions, { contents: 'read' })
  for (const [name, job] of Object.entries(jobs)) {
    assert.equal(job.permissions, undefined, `${name} asks for rights of its own`)
    assert.equal(job.environment?.name, name === deploy.name ? 'production' : undefined, name)
  }
})

const uploads = Object.keys(jobs).flatMap((name) => stepsOf(name).flatMap((step, at) => (step.uses?.startsWith('actions/upload-artifact@') ? [{ name, step, at }] : [])))

test('the Worker is built once, and the one that was checked is the one that ships', () => {
  const [upload] = uploads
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

test('the build carries the agent’s program, compiled on the system its servers run', () => {
  const program = whereRuns('npm run agent:build')
  assert.ok(program.name === build.name && program.at < build.at, 'it is there before the app’s build takes `public/`')
  assert.equal(program.step.run, 'npm run agent:build', 'a program no server can run fails the step')
  assert.equal(program.step['working-directory'], 'app')
  assert.equal(program.step.if, undefined)
  // a program asks for the C library it was built against, and GitHub moves `ubuntu-latest` to a newer one by itself
  assert.equal(jobs[build.name]['runs-on'], SYSTEM_IMAGE)
})

test('no suite of the repository is run by nobody', () => {
  const { scripts } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))
  // the Rust workspace's own commands run at every push, on the commit that is pushed (`scripts/hooks/pre-push`)
  const suites = Object.keys(scripts).filter((name) => name.endsWith(':test') && name !== 'runtime:test')
  for (const suite of suites) whereRuns(`npm run ${suite}\n`)

  const tracked = execFileSync('git', ['ls-files', '--', ':(top)addons', ':(top)infra'], { encoding: 'utf8', cwd: ROOT }).split('\n')
  const folders = new Set(tracked.flatMap((file) => /^(.+)\/test_[^/]+\.py$/.exec(file)?.[1] ?? []))
  assert.ok(folders.size > 1)
  for (const folder of folders) assert.ok(suites.some((suite) => scripts[suite].includes(folder)), folder)
})

test('every image the repository pins by its digest is watched for a newer one, and so are the crates', () => {
  const { updates } = parse(readFileSync(new URL('../../.github/dependabot.yml', import.meta.url), 'utf8'))
  const watched = (kind) => updates.filter((one) => one['package-ecosystem'] === kind).map((one) => one.directory)
  const tracked = execFileSync('git', ['ls-files'], { encoding: 'utf8', cwd: ROOT }).split('\n')
  const pinning = (name) => tracked.filter((file) => name.test(file) && readFileSync(join(ROOT, file), 'utf8').includes('@sha256:'))
  const foldersOf = (files) => files.map((file) => `/${file.slice(0, file.lastIndexOf('/'))}`)

  // a digest never moves by itself: an image nobody watches keeps every hole found in it since
  const images = foldersOf(pinning(/(?:^|\/)Dockerfile$/))
  assert.ok(images.length > 1)
  assert.deepEqual(watched('docker').sort(), images.sort())
  assert.deepEqual(watched('docker-compose').sort(), foldersOf(pinning(/compose[^/]*\.ya?ml$/)).sort())
  assert.deepEqual(watched('cargo'), foldersOf(tracked.filter((file) => file.endsWith('Cargo.lock'))))
})

test('our own server’s release is made of that same build, tried, and handed on beside the Worker', () => {
  const pack = whereRuns('npm run release:pack')
  assert.ok(pack.name === build.name && pack.at > build.at, 'it is packed by the job that built it')
  assert.equal(pack.step.run, 'npm run release:pack', 'a release that fails its trial fails the step')
  assert.equal(pack.step['working-directory'], 'app')
  assert.equal(pack.step.if, undefined)

  const [worker, release, ...more] = uploads
  assert.deepEqual(more, [])
  assert.ok(release.name === build.name && release.at > pack.at, 'it is handed over once it is packed')
  assert.equal(release.step.with.path, 'app/.release')
  assert.equal(release.step.with['include-hidden-files'], true, 'the folder begins with a dot')
  assert.equal(release.step.with['if-no-files-found'], 'error')
  assert.equal(release.step.with['compression-level'], 0, 'it is an archive already')
  // it holds the keys a build makes for itself, and every day of it counts against the repository's storage
  assert.ok(release.step.with['retention-days'] <= 3)
  assert.notEqual(release.step.with.name, worker.step.with.name)
  for (const { step } of uploads) assert.match(step.with.name, /\$\{\{ github\.run_attempt \}\}$/, 'a run started again uploads beside the first')
})

/** A `curl` that answers from `site` and `dashboard`, a `sleep` that does not wait, and what the step under test left. */
function runStep(step, { site, dashboard, repository = tmpdir(), sha }) {
  const work = mkdtempSync(join(tmpdir(), 'uwu-step-'))
  try {
    const answers = { 'dashboard.uwumat9.com': dashboard, 'uwumat9.com': site }
    const curl = `#!${process.execPath}
      const answers = ${JSON.stringify(answers)}
      const { hostname, pathname } = new URL(process.argv.find((argument) => argument.startsWith('https://')))
      const headers = hostname.startsWith('dashboard.') ? 'x-robots-tag: noindex, nofollow\\n' : ''
      const said = { '/api/health': answers[hostname], '/robots.txt': 'Sitemap: https://uwumat9.com/sitemap.xml', '/': '', '/login': headers }[pathname]
      if (said === undefined) process.exit(22)
      process.stdout.write(pathname === '/api/health' ? JSON.stringify(said) : said)`
    writeFileSync(join(work, 'curl'), curl, { mode: 0o755 })
    writeFileSync(join(work, 'sleep'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
    writeFileSync(join(work, 'output'), '')
    const env = { ...withoutGit(process.env), PATH: `${work}${delimiter}${process.env.PATH}`, GITHUB_SHA: sha, GITHUB_OUTPUT: join(work, 'output') }
    const { status, stdout } = spawnSync('bash', ['-c', step.run], { cwd: repository, env, encoding: 'utf8' })
    return { status, said: stdout, output: readFileSync(join(work, 'output'), 'utf8') }
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const BUILT = 'c1'.repeat(20)
const OLDER = 'b0'.repeat(20)
const worker = (commit) => ({ status: 'ok', commit, servedBy: 'worker' })
const ownServer = (commit) => ({ status: 'ok', commit, servedBy: 'ovh' })

test('the commit production runs is the Worker’s, whichever release our own server runs', (t) => {
  const repository = mkdtempSync(join(tmpdir(), 'uwu-history-'))
  t.after(() => rmSync(repository, { recursive: true, force: true }))
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.com']
  const git = (...command) => execFileSync('git', [...identity, ...command], { cwd: repository, env: withoutGit(process.env), encoding: 'utf8' }).trim()
  git('init', '-q')
  const [older, live, sha] = ['older', 'live', 'this one'].map((message) => {
    git('commit', '-q', '--allow-empty', '--no-verify', '-m', message)
    return git('rev-parse', 'HEAD')
  })
  const step = stepsOf('plan').find(({ id }) => id === 'live')
  assert.equal(runStep(step, { site: worker(live), dashboard: ownServer(older), repository, sha }).output, `base=${live}\n`)
  assert.equal(runStep(step, { site: undefined, dashboard: worker(live), repository, sha }).output, 'base=\n', 'a site that does not answer gives no base')
})

test('a deploy ends well when the site and the dashboard run it', () => {
  const smoke = stepsOf(deploy.name).find(({ name }) => name === 'Smoke')
  const { status, said } = runStep(smoke, { site: worker(BUILT), dashboard: worker(BUILT), sha: BUILT })
  assert.equal(status, 0, said)
  assert.doesNotMatch(said, /::(?:error|notice|warning)/)
  assert.equal(runStep(smoke, { site: worker(BUILT), dashboard: ownServer(BUILT), sha: BUILT }).status, 0)
})

test('a Worker that still serves another commit fails the deploy, on either host', () => {
  const smoke = stepsOf(deploy.name).find(({ name }) => name === 'Smoke')
  for (const hosts of [{ site: worker(OLDER), dashboard: worker(BUILT) }, { site: worker(OLDER), dashboard: ownServer(BUILT) }, { site: worker(BUILT), dashboard: worker(OLDER) }]) {
    const { status, said } = runStep(smoke, { ...hosts, sha: BUILT })
    assert.equal(status, 1, JSON.stringify(hosts))
    assert.match(said, /::error::/)
  }
  assert.notEqual(runStep(smoke, { site: worker(BUILT), dashboard: undefined, sha: BUILT }).status, 0, 'a dashboard that does not answer')
})

test('while our own server answers the dashboard, its older release is told and not taken for a failure', () => {
  const smoke = stepsOf(deploy.name).find(({ name }) => name === 'Smoke')
  const { status, said } = runStep(smoke, { site: worker(BUILT), dashboard: ownServer(OLDER), sha: BUILT })
  assert.equal(status, 0, said)
  const notice = said.split('\n').find((line) => line.startsWith('::notice'))
  assert.ok(notice?.includes(OLDER) && notice.includes(BUILT), said)
})
