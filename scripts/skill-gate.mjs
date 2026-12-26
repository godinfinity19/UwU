/**
 * The skills a commit says it used, held to the routing in CLAUDE.md §15 (ADR-179).
 *
 * A commit names the skills its work loaded in one trailer line, `Skills: tdd, rust-best-practices`. Each name must
 * be a folder of `.claude/skills/`, and the kind of change decides which ones must be there: test-first for a
 * feature, the reproduced failure for a fix, the Rust skill for a Rust file. The trailer is the author's own word;
 * what the gate buys is that the word is written at the moment of the commit and checked against the change, so a
 * step taken without its skill is visible in the history instead of in a report written afterwards.
 *
 * No I/O of its own: memory-check hands in a git runner and the skill folders.
 */
import { attempt, reasonOf } from './git-run.mjs'

/** Commits authored before this were made before the rule; the last one of PR 130 is 08:13:48Z. */
export const SKILL_GATE_SINCE = '2026-12-20T08:30:00Z'

const TRAILER = /^skills:[ \t]*(.+)$/gim
const TYPE = /^([a-z]+)(\([^)]*\))?!?:/

/** Each rule: when it applies, and the skills of which at least one must be named. */
export const SKILL_RULES = [
  {
    why: 'a feature, a fix or a speed change is written test-first',
    types: ['feat', 'fix', 'perf'],
    anyOf: ['tdd'],
  },
  { why: 'a fix starts from the failure reproduced', types: ['fix'], anyOf: ['diagnosing-bugs'] },
  {
    why: 'a refactor reshapes a module',
    types: ['refactor'],
    anyOf: ['codebase-design', 'improve-codebase-architecture'],
  },
  {
    why: 'it touches Rust',
    touches: (path) => path.startsWith('runtime/') && /(\.rs|Cargo\.toml)$/.test(path),
    anyOf: ['rust-best-practices'],
  },
  {
    why: 'it touches a migration',
    touches: (path) => path.startsWith('supabase/migrations/'),
    anyOf: ['supabase-postgres-best-practices', 'postgresql-table-design'],
  },
  {
    why: 'it touches the n8n workflow',
    touches: (path) => path.endsWith('n8n-workflow.json'),
    anyOf: ['n8n-workflow-patterns', 'n8n-validation-expert'],
  },
  {
    why: 'it touches the media service',
    touches: (path) => path.startsWith('addons/media/') && !path.endsWith('.md'),
    anyOf: ['uwu-product-runtime', 'python-resilience'],
  },
  {
    why: 'it touches a GitHub workflow',
    touches: (path) => path.startsWith('.github/workflows/'),
    anyOf: [
      'github-actions-efficiency',
      'create-github-action-workflow-specification',
      'deployment-pipeline-design',
    ],
  },
  {
    why: 'it touches a page or a component',
    touches: (path) => /^app\/src\/(app|components)\/.*\.tsx$/.test(path) && !path.endsWith('.test.tsx'),
    anyOf: ['vercel-react-best-practices', 'frontend-ui-engineering', 'impeccable', 'emil-design-eng'],
  },
]

/** The problems a failure prints; the rest are counted. */
const PROBLEMS_SHOWN = 8

/** One record a commit: hash, author date, whole message, then the paths it touched, one a line. */
const LOG_FORMAT = '--format=%x1e%h%x1f%aI%x1f%B%x1f'

/**
 * Gives a clone `origin/main` whatever its refspec maps. `git fetch origin main` does not: in a single-branch clone it
 * fetches main and records it nowhere (read 2026-12-20, git 2.43).
 */
export const FETCH_MAIN = 'git fetch origin +refs/heads/main:refs/remotes/origin/main'

/**
 * The branch's authored commits since main, as `skillProblems` reads them; or, when git cannot say, why and the fix.
 *
 * A gate that read nothing has checked nothing, so a base it cannot find or a log git cannot hand over is a failure,
 * never a branch without commits (W-226); and git that could not look for the base says why in its own words, never
 * that main is missing (W-242).
 *
 * @param {(args: string[]) => string} run runs git with an argument list and answers its output; throws when git fails
 * @returns {{ commits: { hash: string, date: string, message: string, files: string[] }[] } | { unread: string, fix: string }}
 */
export function readBranch(run) {
  const base = attempt(run, ['rev-parse', '--verify', '--quiet', 'origin/main'])
  if ('error' in base) return baseUnread(base.error)
  // a file moved is named under the path it left too: a gate that judges by path would miss what is gone from there
  const log = attempt(run, ['log', '--no-merges', '--no-renames', '--name-only', LOG_FORMAT, 'origin/main..HEAD'])
  if ('error' in log) {
    return { unread: `git log failed: ${reasonOf(log.error)}`, fix: 'git log --oneline origin/main..HEAD' }
  }
  return { commits: log.out.split('\x1e').filter(Boolean).map(commitOf) }
}

/** How `git rev-parse --verify --quiet` says a name is missing: this exit status, and nothing written. */
const MISSING_NAME = 1

/** Why the branch's base could not be read: main missing from this clone, or git itself unable to look (W-242). */
function baseUnread(error) {
  if (error?.status === MISSING_NAME) {
    return { unread: 'origin/main is not known in this clone, so the branch has no base to be read from', fix: FETCH_MAIN }
  }
  return { unread: `git could not look for origin/main: ${reasonOf(error)}`, fix: 'git status' }
}

/**
 * The gate's verdict on a branch as `readBranch` read it: null when every commit names the skills its change
 * needs, else the one failure memory-check prints.
 *
 * @returns {{ level: 'FAIL', title: string, detail: string, fix: string } | null}
 */
export function judgeBranch(branch, known) {
  if ('unread' in branch) {
    return {
      level: 'FAIL',
      title: 'Skills — كوميتات الفرع ماتقرتش',
      detail: `${branch.unread}.\n       بوابة ماقريتش حاجة مافحصتش حاجة، فبتقف بدل ما تعدّي (W-226).`,
      fix: branch.fix,
    }
  }
  const problems = skillProblems(branch.commits, known)
  if (problems.length === 0) return null
  const shown = problems
    .slice(0, PROBLEMS_SHOWN)
    .map((p) => `${p.hash} ${p.subject.slice(0, 50)}\n       ${p.problem}`)
  const more = problems.length > PROBLEMS_SHOWN ? `\n… و${problems.length - PROBLEMS_SHOWN} غيرها` : ''
  return {
    level: 'FAIL',
    title: `Skills — ${problems.length} مشكلة في سطر المهارات`,
    detail: `${shown.join('\n')}${more}`,
    fix: 'زوّد السطر `Skills: …` في الكوميت اللي لسه مااتدفعش (git commit --amend أو rebase)، بالمهارات اللي اتحمّلت فعلًا (CLAUDE.md §15).',
  }
}

function commitOf(record) {
  const [hash, date, message, paths] = record.split('\x1f')
  return { hash, date, message: message.trim(), files: paths.split('\n').filter(Boolean) }
}

/** The skill names a commit message's `Skills:` trailer lines carry, in order. The subject line is never a trailer. */
export function skillsNamedIn(message) {
  const body = message.split('\n').slice(1).join('\n')
  return [...body.matchAll(TRAILER)].flatMap((match) => match[1].split(/[\s,]+/).filter(Boolean))
}

/**
 * What is wrong with each commit's trailer, one entry per problem.
 *
 * @param {{ hash: string, date: string, message: string, files: string[] }[]} commits authored commits, merges left out
 * @param {Set<string>} known the folder names under `.claude/skills/`
 * @returns {{ hash: string, subject: string, problem: string }[]}
 */
export function skillProblems(commits, known) {
  const since = Date.parse(SKILL_GATE_SINCE)
  return commits
    .filter((c) => Date.parse(c.date) >= since && !c.message.startsWith('Revert "'))
    .flatMap((c) => problemsOf(c, known))
}

function problemsOf(commit, known) {
  const subject = commit.message.split('\n')[0]
  const named = skillsNamedIn(commit.message)
  const at = (problem) => ({ hash: commit.hash, subject, problem })
  if (named.length === 0) {
    return [at('no `Skills:` trailer: name the skills this change loaded, e.g. `Skills: tdd`')]
  }
  const unknown = named.filter((name) => !known.has(name))
  const type = TYPE.exec(subject)?.[1] ?? ''
  const missing = SKILL_RULES.filter((rule) => appliesTo(rule, type, commit.files)).filter(
    (rule) => !rule.anyOf.some((name) => named.includes(name)),
  )
  return [
    ...unknown.map((name) => at(`\`${name}\` is not a skill in .claude/skills/`)),
    ...missing.map((rule) => at(`${rule.why}: name ${rule.anyOf.map((n) => `\`${n}\``).join(' or ')}`)),
  ]
}

function appliesTo(rule, type, files) {
  return (rule.types?.includes(type) ?? false) || (rule.touches ? files.some(rule.touches) : false)
}
