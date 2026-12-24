import { attempt, reasonOf, unreadVerdict } from './git-run.mjs'

/**
 * The code commits made since a memory file was last touched: what memory-check's SILENCE counts.
 *
 * Authored commits only, never merges: a merge brings its commits, which are counted where they were made. Counting
 * merges made a pull request that touched no code path count every earlier merge on main as code the file had not
 * caught up with. git follows such a merge's first parent, and keeps each earlier merge whose other parent is an
 * ancestor of the file's last touch but not the touch itself (ISSUES CL-185: the deploy of 7b0559c stopped there).
 *
 * `run` runs git with an argument list (no shell) and answers its output; it throws when git fails, and the throw
 * passes through. The answer is one line per commit, `<short hash> <subject>`, newest first; null when no commit has
 * touched the file.
 */
export function codeCommitsSince(run, file, paths) {
  const lastTouch = run(['log', '-1', '--format=%H', '--', file])
  if (!lastTouch) return null
  const listed = run(['log', '--no-merges', '--format=%h %s', `${lastTouch}..HEAD`, '--', ...paths])
  return listed.split('\n').filter(Boolean)
}

/** How many of the commits a memory file has not caught up with the finding lists by name. */
const COMMITS_SHOWN = 5

/**
 * SILENCE's verdict on one memory file: null when no code commit has passed it, a WARN while `threshold` or fewer
 * have, a FAIL past that, and a FAIL when git could not say: a history git refused to read is not an untouched file,
 * and a list it refused to hand over is not an empty one (W-227).
 *
 * @param {(args: string[]) => string} run runs git with an argument list and answers its output; throws when git fails
 * @param {string} file the memory file, from the repository's top
 * @param {number} threshold the code commits the file may fall behind before it fails the gate
 * @param {string[]} paths the paths whose commits count as code
 * @returns {{ level: 'FAIL' | 'WARN', title: string, detail: string, fix: string } | null}
 */
export function judgeSilence(run, file, threshold, paths) {
  let commits
  try {
    commits = codeCommitsSince(run, file, paths)
  } catch (error) {
    return unreadVerdict(`${file} — git ماقالش الملف متأخّر ولا لأ`, error)
  }
  if (commits === null) {
    return { level: 'WARN', title: `${file} — لم يُلمَس في أي كوميت`, detail: 'لا تاريخ لهذا الملف في git.', fix: `تتبّعه: git add ${file}` }
  }
  const n = commits.length
  if (n === 0) return null
  const more = n > COMMITS_SHOWN ? `\n     … و${n - COMMITS_SHOWN} غيرها` : ''
  return {
    level: n > threshold ? 'FAIL' : 'WARN',
    title: `${file} متأخّر بـ${n} كوميت كود`,
    detail: `آخر تعديل عليه كان قبل:\n     ${commits.slice(0, COMMITS_SHOWN).join('\n     ')}${more}`,
    fix: `افتح ${file} وأضِف ما تغيّر — أو أغلِق بندًا برقم كوميته.`,
  }
}

/** How many of the uncommitted code files the warning lists by name. */
const FILES_SHOWN = 4

/**
 * DIRTY TREE's advisory verdict: a WARN when code is edited and not committed while no memory file is, else null.
 *
 * The edited files are read by name alone, NUL-separated, each tracked one against HEAD and each new one not ignored:
 * a runner trims git's answer, and `git status --porcelain` opens a line with a space that trim takes, with a letter
 * of the first path after it (BUG-65). Git that could not list them is said, as a warning like the check itself.
 *
 * @param {(args: string[]) => string} run runs git with an argument list and answers its output; throws when git fails
 * @param {string[]} paths the paths whose files count as code
 * @param {string[]} memoryFiles the memory files, from the repository's top
 * @returns {{ level: 'WARN', title: string, detail: string, fix: string } | null}
 */
export function judgeDirtyTree(run, paths, memoryFiles) {
  const tracked = attempt(run, ['diff', '--name-only', '-z', 'HEAD'])
  if ('error' in tracked) return unlisted(tracked.error)
  const added = attempt(run, ['ls-files', '-z', '--others', '--exclude-standard'])
  if ('error' in added) return unlisted(added.error)
  const changed = [...namesOf(tracked.out), ...namesOf(added.out)]
  const code = changed.filter((path) => paths.some((prefix) => path.startsWith(prefix)))
  if (code.length === 0 || changed.some((path) => memoryFiles.includes(path))) return null
  const more = code.length > FILES_SHOWN ? ' …' : ''
  return {
    level: 'WARN',
    title: 'تعديلات كود غير مكوميتة بلا أي تحديث ذاكرة',
    detail: `${code.length} ملف: ${code.slice(0, FILES_SHOWN).join(' · ')}${more}`,
    fix: 'قبل الكوميت: هل هذا التغيير يفتح بندًا أو يغلقه؟',
  }
}

const namesOf = (text) => text.split('\0').filter(Boolean)

const unlisted = (error) => ({
  level: 'WARN',
  title: 'الشجرة — git ماقالش إيه اللي اتعدّل',
  detail: `git: ${reasonOf(error)}`,
  fix: 'git status',
})
