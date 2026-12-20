/**
 * The skills a commit says it used, held to the routing in CLAUDE.md §15 (ADR-179).
 *
 * A commit names the skills its work loaded in one trailer line, `Skills: tdd, rust-best-practices`. Each name must
 * be a folder of `.claude/skills/`, and the kind of change decides which ones must be there: test-first for a
 * feature, the reproduced failure for a fix, the Rust skill for a Rust file. The trailer is the author's own word;
 * what the gate buys is that the word is written at the moment of the commit and checked against the change, so a
 * step taken without its skill is visible in the history instead of in a report written afterwards.
 *
 * Pure: memory-check reads the commits and the skill folders and hands them in.
 */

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
