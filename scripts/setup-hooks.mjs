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

/* Every hook this repo ships. Listed rather than read from disk on purpose: a
   hook that silently disappears from the directory would then silently stop
   being verified, and "the gate is live" would go back to being a guess. */
const HOOKS = ['pre-commit', 'pre-push']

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

  const missing = HOOKS.filter((h) => !existsSync(path.join(root, HOOKS_DIR, h)))
  if (missing.length) {
    console.error(
      `✖ Expected ${missing.map((h) => `${HOOKS_DIR}/${h}`).join(' and ')} — missing.`,
    )
    process.exitCode = 1
    return
  }

  /* On a fresh clone git restores the tracked mode bit, but a file created on
     Windows and committed without it would arrive non-executable. Setting it
     locally costs nothing and removes a confusing "hook silently ignored". */
  for (const hook of HOOKS) {
    try {
      chmodSync(path.join(root, HOOKS_DIR, hook), 0o755)
    } catch {
      /* Windows filesystems reject the bit; git's own index mode is what counts. */
    }
  }

  const current = (() => {
    try {
      return git('config', '--get', 'core.hooksPath')
    } catch {
      return ''
    }
  })()

  /* `--verify` reports without changing anything, and exits non-zero when the
     gate is not live. Use it when you want to KNOW, not to fix. */
  const verifyOnly = process.argv.includes('--verify')

  if (current === HOOKS_DIR) {
    console.log(`✓ core.hooksPath is ${HOOKS_DIR} — ${HOOKS.join(' + ')} are live`)
  } else if (verifyOnly) {
    console.error(
      `✖ core.hooksPath is ${current ? `"${current}"` : 'unset'}, not ${HOOKS_DIR}.\n` +
        `  The ${HOOKS.join(' and ')} gates are NOT running. Fix: npm run hooks:install`,
    )
    process.exitCode = 1
    return
  } else {
    git('config', 'core.hooksPath', HOOKS_DIR)
    console.log(`✓ core.hooksPath set to ${HOOKS_DIR}${current ? ` (was: ${current})` : ''}`)
  }

  /* THIS HAS ALREADY HAPPENED ONCE. `core.hooksPath` is a single repository-wide
     setting — it lives in `.git/config`, which every worktree of this repo
     SHARES — so any tool, script or parallel session that writes it silently
     disarms the gate everywhere, for everyone, with no error and no output. A
     commit then succeeds looking exactly like a commit that was scanned.
     That is precisely why the history scan in CI is not redundant with this
     hook: the hook can be switched off by accident, and CI cannot. */
  if (current && current !== HOOKS_DIR) {
    console.warn(
      `! it had been pointed at "${current}" — commits made in that window were NOT scanned.\n` +
        '    Run `npm run scan:secrets` to check the history before trusting them.',
    )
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
