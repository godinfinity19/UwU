/**
 * Which changed files can leave the code graph behind (ISSUES §3 "graphify + بوابة الدفع"; ME-129, ME-139).
 *
 * `graphify update .` re-reads the code only. The memory files, docs and pictures in the graph came from a separate
 * extraction run by hand, so a commit that touches nothing but them leaves the tool nothing to write, and the stamp
 * in `graphify-out/GRAPH_REPORT.md` could never reach that commit: the push stopped on a graph that was current.
 * memory-check therefore compares the snapshot the graph was built from with the one checked out, in these files
 * only. No dependencies.
 */

/** The files `graphify update .` reads, by extension. */
export const GRAPHED = /\.(tsx?|jsx?|mjs|cjs|py|rs|sql|sh|json)$/i

/**
 * The changed files that `graphify update .` reads, in their given order.
 * @param {readonly string[]} files paths as `git diff --name-only` prints them
 * @returns {string[]}
 */
export function graphedFiles(files) {
  return files.filter((file) => GRAPHED.test(file))
}
