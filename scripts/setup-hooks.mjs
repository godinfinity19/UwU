#!/usr/bin/env node
/**
 * Point this clone's git hooks at the tracked `scripts/hooks/` directory.
 *
 * WHY this script exists at all: `.git/hooks/` is not version-controlled, so a
 * hook committed to the repo does nothing until each clone opts in. That is the
 * single reason "we have a pre-commit hook" is so often untrue in practice.
 * `core.hooksPath` is the opt-in, and it is one command — so it belongs in a
 * script that `npm run setup` calls, not in a README step nobody performs.
 *
 * Idempotent. Safe to re-run.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, chmodSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'

const HOOKS_DIR = 'scripts/hooks'

/** Run a git command, returning trimmed stdout. Throws with git's own message. */
function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8' }).trim()
}

function main() {
  let root
  try {
    root = git('rev-parse', '--show-toplevel')
  } catch {
    console.error('✖ Not inside a git repository — nothing to configure.')
    process.exitCode = 1
    return
  }

  const hookFile = path.join(root, HOOKS_DIR, 'pre-commit')
  if (!existsSync(hookFile)) {
    console.error(`✖ Expected the hook at ${HOOKS_DIR}/pre-commit — it is missing.`)
    process.exitCode = 1
    return
  }

  /* On a fresh clone git restores the tracked mode bit, but a file created on
     Windows and committed without it would arrive non-executable. Setting it
     locally costs nothing and removes a confusing "hook silently ignored". */
  try {
    chmodSync(hookFile, 0o755)
  } catch {
    /* Windows filesystems reject the bit; git's own index mode is what counts. */
  }

  const current = (() => {
    try {
      return git('config', '--get', 'core.hooksPath')
    } catch {
      return ''
    }
  })()

  if (current === HOOKS_DIR) {
    console.log(`✓ core.hooksPath already set to ${HOOKS_DIR}`)
  } else {
    git('config', 'core.hooksPath', HOOKS_DIR)
    console.log(`✓ core.hooksPath set to ${HOOKS_DIR}${current ? ` (was: ${current})` : ''}`)
  }

  /* Report, do not enforce. The hook itself fails closed when gitleaks is
     missing; duplicating that as a hard failure here would block `npm run
     setup` on a machine that is only ever going to read the code. */
  const found = (() => {
    const probe = process.platform === 'win32' ? 'where' : 'which'
    try {
      execFileSync(probe, ['gitleaks'], { stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  })()

  if (found) {
    console.log('✓ gitleaks found on PATH')
  } else {
    console.warn(
      '! gitleaks is NOT on PATH — commits will be BLOCKED until it is installed.\n' +
        '    Windows  winget install --id Gitleaks.Gitleaks --exact\n' +
        '    macOS    brew install gitleaks\n' +
        '    Linux    https://github.com/gitleaks/gitleaks/releases',
    )
  }
}

main()
