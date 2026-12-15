/**
 * The code commits made since a memory file was last touched: what memory-check's SILENCE counts.
 *
 * Authored commits only, never merges: a merge brings its commits, which are counted where they were made. Counting
 * merges made a pull request that touched no code path count every earlier merge on main as code the file had not
 * caught up with. git follows such a merge's first parent, and keeps each earlier merge whose other parent is an
 * ancestor of the file's last touch but not the touch itself (ISSUES CL-185: the deploy of 7b0559c stopped there).
 *
 * `run` runs git with an argument list (no shell) and answers its output, or '' when git failed. The answer is one
 * line per commit, `<short hash> <subject>`, newest first; null when no commit has touched the file.
 */
export function codeCommitsSince(run, file, paths) {
  const lastTouch = run(['log', '-1', '--format=%H', '--', file])
  if (!lastTouch) return null
  const listed = run(['log', '--no-merges', '--format=%h %s', `${lastTouch}..HEAD`, '--', ...paths])
  return listed.split('\n').filter(Boolean)
}
