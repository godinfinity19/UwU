import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/* The seam is the command itself: CI, Deploy and a person at a terminal all reach the gate
   through `node scripts/check-dead-classes.mjs`, so each test runs it and reads its exit and its words. */
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'check-dead-classes.mjs')

const WRITTEN = new Date('2026-11-20T10:00:00Z')
const BUILT = new Date('2026-11-21T10:00:00Z')
const LATER = new Date('2026-11-22T10:00:00Z')

/* What the stylesheet is made from besides the sources: Tailwind's settings, PostCSS's, and the
   lockfile that pins Tailwind's version. */
const SETTINGS = ['tailwind.config.ts', 'postcss.config.mjs', 'package-lock.json']

const write = (path, text, time) => {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, text)
  utimesSync(path, time, time)
}

const made = []
after(() => made.forEach((root) => rmSync(root, { recursive: true, force: true })))

/** A Next project laid out like `app/`, every file written a day before its build. */
const nextProject = ({ classes = 'p-4', finished = true } = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'dead-classes-'))
  made.push(root)
  const app = join(root, 'app')
  write(join(app, 'src', 'Box.tsx'), `export const Box = () => <div className="${classes}" />`, WRITTEN)
  for (const file of SETTINGS) write(join(app, file), '{}', WRITTEN)
  write(join(app, '.next', 'static', 'css', 'a1.css'), '.p-4{padding:1rem}', BUILT)
  if (finished) write(join(app, '.next', 'BUILD_ID'), 'build-1', BUILT)
  return app
}

const check = (app, args = []) =>
  spawnSync(process.execPath, [SCRIPT, ...args], {
    cwd: dirname(app),
    env: { ...process.env, DC_SRC: join(app, 'src'), DC_CSS: join(app, '.next', 'static', 'css') },
    encoding: 'utf8',
  })

test('with no finished build it refuses, says how to make one, and builds nothing', () => {
  const app = nextProject({ finished: false })

  const result = check(app)

  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /no finished production build/)
  assert.match(result.stderr, /run build/)
  assert.deepEqual(readdirSync(join(app, '.next')), ['static'])
})

test('a finished build newer than its sources is checked, and passes when every class has CSS', () => {
  const result = check(nextProject())

  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /0 dead classes/)
})

test('a class the build emits no CSS for is listed with its file', () => {
  const result = check(nextProject({ classes: 'p-4 p-13' }))

  assert.equal(result.status, 1, result.stderr)
  assert.match(result.stderr, /1 DEAD CLASSES/)
  assert.match(result.stderr, /p-13 +\S*Box\.tsx/)
})

test('a source changed after the build is refused by name, and nothing is checked', () => {
  const app = nextProject({ classes: 'p-4 p-13' })
  write(join(app, 'src', 'ui', 'Later.tsx'), 'export const Later = () => null', LATER)

  const result = check(app)

  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /older than/)
  assert.match(result.stderr, /Later\.tsx/)
  assert.doesNotMatch(result.stderr, /DEAD CLASSES/)
})

for (const file of SETTINGS) {
  test(`${file} changed after the build is refused by name`, () => {
    const app = nextProject()
    write(join(app, file), '{ "changed": true }', LATER)

    const result = check(app)

    assert.equal(result.status, 2, result.stderr)
    assert.ok(result.stderr.includes(join(app, file)), result.stderr)
  })
}

test('a project without one of them is refused by name, since its age cannot be read', () => {
  const app = nextProject()
  rmSync(join(app, 'tailwind.config.ts'))

  const result = check(app)

  assert.equal(result.status, 2, result.stderr)
  assert.ok(result.stderr.includes(join(app, 'tailwind.config.ts')), result.stderr)
})

test('a sources folder with nothing in it is refused, not passed as clean', () => {
  const app = nextProject()
  rmSync(join(app, 'src'), { recursive: true })
  mkdirSync(join(app, 'src'))

  const result = check(app)

  assert.equal(result.status, 2, result.stderr)
  assert.doesNotMatch(result.stdout, /0 dead classes/)
})

test('takes no arguments: the old `--no-build` is refused with the reason, since nothing builds now', () => {
  const result = check(nextProject(), ['--no-build'])

  assert.equal(result.status, 2, result.stderr)
  assert.match(result.stderr, /takes no arguments/)
  assert.match(result.stderr, /never builds/)
})
