/**
 * git for the push gates (memory-check, runtime-deny): an argument list in, git's trimmed output out, a throw when git
 * fails. No shell between them, so a format with a space stays one argument. A gate reads each answer through
 * `attempt` and words a failure with `reasonOf`, so git that could not answer stops the gate in git's own words rather
 * than reading as nothing to report (W-226, W-227).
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

/**
 * What git answered, or what it threw. Only the read is inside: a parse of the answer stays with the caller, so a
 * parse error is never worded as git's.
 *
 * @param {(args: string[]) => string} run
 * @param {string[]} args
 * @returns {{ out: string } | { error: unknown }}
 */
export function attempt(run, args) {
  try {
    return { out: run(args) }
  } catch (error) {
    return { error }
  }
}

/**
 * Git's own first line when it wrote one, else what stopped the runner.
 *
 * @param {unknown} error what a runner threw
 * @returns {string}
 */
export function reasonOf(error) {
  const said = String(error?.stderr ?? '').trim().split('\n')[0]
  if (said) return said
  if (error?.code === 'ENOBUFS') return 'ENOBUFS (the answer outgrew the buffer git is read with)'
  return String(error?.code ?? error?.message ?? error).split('\n')[0]
}

/**
 * The verdict of a check git could not answer: a failure in git's own words. A check that read nothing has checked
 * nothing, so it stops the push rather than reading as nothing to report (W-226, W-227).
 *
 * @param {string} title what the check could not tell, as memory-check prints it
 * @param {unknown} error what the runner threw
 * @returns {{ level: 'FAIL', title: string, detail: string, fix: string }}
 */
export function unreadVerdict(title, error) {
  return {
    level: 'FAIL',
    title,
    detail: `git: ${reasonOf(error)}\n     فحص ماقراش حاجة مافحصش حاجة، فبيقف بدل ما يعدّي (W-227).`,
    fix: 'صلّح اللي git قاله فوق، وبعدين: npm run memory:strict',
  }
}
