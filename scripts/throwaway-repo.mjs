/**
 * A throwaway git repository for the memory gate's tests (memory-silence, skill-gate). `run` is the runner the
 * modules under test take: an argument list in, git's output out, a throw when git fails. Git's output is answered,
 * never printed, so a test that expects git to fail stays quiet.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** A fixed author and no line-ending rewrite, so a commit is made the same way on every machine. */
const AUTHOR = ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false']
const QUIET = ['pipe', 'pipe', 'pipe']

/** A new repository on `main`, with no commit yet. */
export function throwawayRepo(prefix) {
  const repo = repoAt(mkdtempSync(join(tmpdir(), `${prefix}-`)))
  repo.git('init', '-q', '-b', 'main')
  return repo
}

function repoAt(dir) {
  const git = (...args) =>
    execFileSync('git', [...AUTHOR, ...args], { cwd: dir, encoding: 'utf8', stdio: QUIET }).trim()
  const commit = (message, files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(dir, path)), { recursive: true })
      writeFileSync(join(dir, path), text)
    }
    git('add', '-A')
    git('commit', '-q', '-m', message)
  }
  /** A clone that knows `branch` alone, as `git clone --single-branch` leaves one. */
  const cloneOnly = (branch) => {
    const copy = mkdtempSync(join(tmpdir(), 'clone-'))
    execFileSync('git', ['clone', '-q', '--single-branch', '--branch', branch, dir, copy], { stdio: QUIET })
    return repoAt(copy)
  }
  return {
    dir,
    git,
    commit,
    cloneOnly,
    run: (args) => git(...args),
    done: () => rmSync(dir, { recursive: true, force: true }),
  }
}
