/**
 * Which changed files can leave the code graph behind (ISSUES §3 "graphify + بوابة الدفع"; ME-129, ME-139).
 *
 * `graphify update .` re-reads the code only. The memory files, docs and pictures in the graph came from a separate
 * extraction run by hand, so a commit that touches nothing but them leaves the tool nothing to write, and the stamp
 * in `graphify-out/GRAPH_REPORT.md` could never reach that commit: the push stopped on a graph that was current.
 * memory-check therefore compares the snapshot the graph was built from with the one checked out, in these files
 * only.
 */
import { attempt, reasonOf, unreadVerdict } from './git-run.mjs'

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

/** The line `graphify update .` stamps its report with: the commit the graph was built from. */
const STAMP = /Built from commit:\s*`?([0-9a-f]{6,40})`?/i

/** How many of the changed code files the finding lists by name. */
const FILES_SHOWN = 5

/**
 * STALE MAP's verdict: null when the graph was built from the commit checked out, or from one whose code files are
 * the same; else what is missing or how far behind it is, and a FAIL when git could not say: a commit git could not
 * name is not the one the graph was built from, and a comparison it refused is not an empty one (W-227).
 *
 * @param {(args: string[]) => string} run runs git with an argument list and answers its output; throws when git fails
 * @param {string | null} report `graphify-out/GRAPH_REPORT.md` as read, null when there is none
 * @returns {{ level: 'FAIL' | 'WARN', title: string, detail: string, fix: string } | null}
 */
export function judgeGraph(run, report) {
  if (report === null) {
    return { level: 'WARN', title: 'Graphify — لا يوجد رسم', detail: 'graphify-out/GRAPH_REPORT.md غير موجود.', fix: 'graphify build .' }
  }
  const stamp = report.match(STAMP)
  if (!stamp) {
    return { level: 'WARN', title: 'Graphify — لا يمكن قراءة كوميت البناء', detail: 'سطر «Built from commit» مفقود.', fix: 'graphify update .' }
  }
  return compareWithHead(run, stamp[1])
}

/** The graph's commit against the one checked out, each read through git that throws when it cannot answer. */
function compareWithHead(run, built) {
  const head = attempt(run, ['rev-parse', 'HEAD'])
  if ('error' in head) return unread(head.error)
  if (head.out.startsWith(built)) return null
  const kind = attempt(run, ['cat-file', '-t', built])
  if ('error' in kind || kind.out !== 'commit') {
    const said = 'error' in kind ? ` (git: ${reasonOf(kind.error)})` : ''
    return { level: 'FAIL', title: 'Graphify — كوميت البناء مش في الريبو ده', detail: `الرسم مبنيّ من ${built}، والكوميت ده مش موجود هنا${said}.`, fix: 'graphify update .' }
  }
  // the snapshot the graph was built from against the one checked out, in the files `graphify update` reads: a commit
  // of memory files, docs or pictures leaves it nothing to write, so its stamp could never reach that commit (ISSUES §3),
  // and a merge of code the graph already read changes none of them
  const diff = attempt(run, ['diff', '--no-renames', '--name-only', built, 'HEAD'])
  if ('error' in diff) return unread(diff.error)
  const changed = graphedFiles(linesOf(diff.out))
  if (changed.length === 0) return null
  const since = attempt(run, ['rev-list', `${built}..HEAD`])
  if ('error' in since) return unread(since.error)
  const behind = linesOf(since.out).length
  const more = changed.length > FILES_SHOWN ? `\n     … و${changed.length - FILES_SHOWN} غيرها` : ''
  return {
    level: behind > 0 ? 'FAIL' : 'WARN',
    title: `Graphify متأخّر بـ${behind} كوميت`,
    detail: `الرسم مبنيّ من ${built} · الرأس ${head.out.slice(0, 8)} · ${changed.length} ملف كود اتغيّر:\n     ${changed.slice(0, FILES_SHOWN).join('\n     ')}${more}`,
    fix: 'graphify update .  (تزايدي · بلا تكلفة API)',
  }
}

const unread = (error) => unreadVerdict('Graphify — git ماقالش الرسم متأخّر ولا لأ', error)

const linesOf = (text) => text.split('\n').filter(Boolean)
