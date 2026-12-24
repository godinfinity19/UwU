/**
 * git for the push gates (memory-check, runtime-deny, source-check): an argument list in, git's trimmed output out, a
 * throw when git fails. No shell between them, so a format with a space stays one argument. A gate reads each answer
 * through `attempt` and words a failure with `reasonOf`, so git that could not answer stops the gate in git's own words
 * rather than reading as nothing to report (W-226, W-227); and a gate that checks files reads them as HEAD holds them,
 * through `exportCommitted`, never as the working tree does.
 */
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Node stops reading a child's output at 1 MiB unless told otherwise, and the skill gate's log carries whole messages
 * and file lists: 73 KB for the 49 commits of claude/new-vision-rust on 2026-12-20, 679 KB for its last 200.
 * A log past this fails the gate in its own words rather than reading as a branch with nothing on it (W-226).
 */
const GIT_OUTPUT_MAX = 64 * 1024 * 1024

/**
 * A folder as a tar of its committed files: `runtime/` was 0.3 MB on 2026-12-21 and `app/`, pictures and loops
 * included, 49 MB. A folder past this fails its gate in its own words rather than reading as an empty one.
 */
const ARCHIVE_MAX = 512 * 1024 * 1024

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

/**
 * `path` as HEAD holds it, unpacked in a new directory under the system's temporary one: what the push sends, without
 * the working tree's edits, its untracked files or what git ignores. The caller removes the directory. `git archive`
 * leaves out a file `.gitattributes` marks `export-ignore`, and no file was marked on 2026-12-21: one marked would be
 * missing from every gate's copy. Every file carries the time it was unpacked, not the commit's (`tar -m`): a tool that
 * judges its own cache by file times, as cargo does, must never take a build made later than an older commit for that
 * commit's (`ME-290`).
 *
 * @param {string} root the repository's top directory
 * @param {string} path a folder of the repository
 * @param {string[]} [beside] what else goes into the copy at its own place, where HEAD holds it
 * @returns {string} the new directory, holding `path` inside it
 */
export function exportCommitted(root, path, beside = []) {
  const paths = [path, ...beside.filter((other) => isCommitted(root, other))]
  const archive = spawnSync('git', ['archive', '--format=tar', 'HEAD', ...paths], { cwd: root, maxBuffer: ARCHIVE_MAX })
  if (archive.status !== 0) {
    throw new Error(`git archive HEAD ${paths.join(' ')}: ${String(archive.stderr ?? '').trim() || archive.error}`)
  }
  const copy = mkdtempSync(join(tmpdir(), 'committed-'))
  const unpack = spawnSync('tar', ['-x', '-m', '-f', '-', '-C', copy], { input: archive.stdout })
  if (unpack.status !== 0) {
    rmSync(copy, { recursive: true, force: true })
    throw new Error(`tar: ${String(unpack.stderr ?? '').trim() || unpack.error}`)
  }
  return copy
}

/** Whether HEAD holds something at `path`. */
const isCommitted = (root, path) => spawnSync('git', ['cat-file', '-e', `HEAD:${path}`], { cwd: root }).status === 0
