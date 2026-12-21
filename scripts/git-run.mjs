/**
 * git for the push gates (memory-check, runtime-deny): an argument list in, git's trimmed output out, a throw when git
 * fails. No shell between them, so a format with a space stays one argument.
 */
import { execFileSync } from 'node:child_process'

/**
 * Node stops reading a child's output at 1 MiB unless told otherwise, and the skill gate's log carries whole messages
 * and file lists: 73 KB for the 49 commits of claude/new-vision-rust on 2026-12-20, 679 KB for its last 200.
 * A log past this fails the gate in its own words rather than reading as a branch with nothing on it (W-226).
 */
const GIT_OUTPUT_MAX = 64 * 1024 * 1024

/**
 * The runner the gates hand to `readBranch` and `codeCommitsSince`, rooted at the repository's top.
 *
 * @param {string} root the repository's top directory
 * @returns {(args: string[]) => string}
 */
export function gitIn(root) {
  return (args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: GIT_OUTPUT_MAX,
    }).trim()
}
