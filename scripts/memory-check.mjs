#!/usr/bin/env node
/**
 * memory-check — the staleness guard.
 *
 * WHY THIS EXISTS
 * ---------------
 * The constitution says "read the memory files first, update them last". That
 * rule has been written in CLAUDE.md since day one and it has already failed in
 * practice (see ISSUES.md → ME-5: "written in CLAUDE.md and that was not
 * enough"). A rule no machine enforces decays.
 *
 * So this is the machine. It answers one question with evidence, not memory:
 *
 *     Do the memory files still describe the code that exists right now?
 *
 * It checks seven kinds of lie:
 *   1. SILENCE    — code moved, the memory files did not.
 *   2. BAD MATH   — the header claims counts that do not match the rows below it.
 *   3. STALE MAP  — the Graphify graph was built from code that has changed since
 *                   (scripts/graph-stamp.mjs: a docs-only commit changes none of it).
 *   4. FAKE DATE  — "last updated" says today but nothing was actually edited.
 *   5. DIRTY TREE — code edited with no memory file touched (advisory).
 *   6. UNREADABLE — a session block the outside journal could not parse
 *                   (scripts/session-log-lint.mjs, ISSUES W-26).
 *   7. UNSKILLED  — a commit on the branch that does not name the skills its kind of
 *                   change needs (scripts/skill-gate.mjs, ADR-179).
 *
 * USAGE
 *   node scripts/memory-check.mjs            report only, always exit 0
 *   node scripts/memory-check.mjs --strict   exit 1 on any FAIL  (hooks / CI)
 *
 * No dependencies. Node >= 18.
 */

import { execFileSync, execSync } from 'node:child_process'
import { readFileSync, existsSync, readdirSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

import { graphedFiles } from './graph-stamp.mjs'
import { codeCommitsSince } from './memory-silence.mjs'
import { lintSessionLog } from './session-log-lint.mjs'
import { skillProblems } from './skill-gate.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const STRICT = process.argv.includes('--strict')

/** Paths whose movement obliges a memory update. */
const CODE_PATHS = ['app/', 'supabase/', 'scripts/', '.github/']

/** How many code commits may pass before an un-updated memory file is a failure. */
const THRESHOLD = { ISSUES: 3, CHANGELOG: 3 }

const git = (cmd) => {
  try {
    return execSync(`git ${cmd}`, { cwd: ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  } catch {
    return ''
  }
}
/** git with an argument list, no shell between: a format with a space stays one argument. */
const gitArgs = (args) => {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim()
  } catch {
    return ''
  }
}
const read = (f) => (existsSync(resolve(ROOT, f)) ? readFileSync(resolve(ROOT, f), 'utf8') : null)

const findings = []
let extra = ''
const add = (level, title, detail, fix) => findings.push({ level, title, detail, fix })

// ─────────────────────────────────────────────────────────────
// 1. SILENCE — code moved, memory did not
// ─────────────────────────────────────────────────────────────
function checkSilence(file, threshold) {
  // merges are not counted: they bring commits counted where they were made (scripts/memory-silence.mjs, CL-185)
  const commits = codeCommitsSince(gitArgs, file, CODE_PATHS)
  if (commits === null) {
    add('WARN', `${file} — لم يُلمَس في أي كوميت`, 'لا تاريخ لهذا الملف في git.', `تتبّعه: git add ${file}`)
    return
  }
  const n = commits.length
  if (n === 0) return
  const level = n > threshold ? 'FAIL' : 'WARN'
  const subjects = commits.slice(0, 5)
  add(
    level,
    `${file} متأخّر بـ${n} كوميت كود`,
    `آخر تعديل عليه كان قبل:\n     ${subjects.join('\n     ')}${n > 5 ? `\n     … و${n - 5} غيرها` : ''}`,
    `افتح ${file} وأضِف ما تغيّر — أو أغلِق بندًا برقم كوميته.`,
  )
}

// ─────────────────────────────────────────────────────────────
// 2. BAD MATH — the header lies about its own rows
// ─────────────────────────────────────────────────────────────
function checkIssueCounts() {
  const src = read('ISSUES.md')
  if (!src) return add('FAIL', 'ISSUES.md غير موجود', 'ملف الذاكرة الأساسي مفقود.', 'استعِده من git.')

  const header = src.match(/\*\*مفتوح:\*\*\s*(\d+)[\s\S]*?\*\*مُغلَق:\*\*\s*(\d+)/)
  if (!header) {
    add('WARN', 'ISSUES.md — لا يمكن قراءة العدّادات', 'سطر «آخر تحديث» لا يطابق الصيغة المتوقّعة.', 'أعِد الصيغة: **مفتوح:** N · **مُغلَق:** M')
    return
  }
  const [, declaredOpen, declaredClosed] = header.map(Number)

  // Count unique item ids in table rows: | **XXX-9** |
  const ids = [...src.matchAll(/^\|\s*\*\*([A-Z]+-\d+)\*\*\s*\|/gm)].map((m) => m[1])
  const unique = [...new Set(ids)]

  // The convention, stated once here so the number can never be a matter of taste:
  //   OPEN   = something is broken or missing and someone must act.   SEC · PRD · INF · BUG
  //   CLOSED = fixed, kept for history.                               CL
  //   Neither: W  (weak logic — works, could be better; a backlog, not a defect)
  //            ME (mistakes already made — a permanent lesson, never "open")
  const OPEN_PREFIXES = ['SEC-', 'PRD-', 'INF-', 'BUG-']
  const open = unique.filter((i) => OPEN_PREFIXES.some((p) => i.startsWith(p)))
  const closed = unique.filter((i) => i.startsWith('CL-'))
  const weak = unique.filter((i) => i.startsWith('W-'))
  const mistakes = unique.filter((i) => i.startsWith('ME-'))
  extra = `  (خارج العدّ: ${weak.length} منطق ضعيف · ${mistakes.length} درس مكتوب)`

  if (open.length !== declaredOpen) {
    add(
      'FAIL',
      `ISSUES.md — العدّاد «مفتوح» يكذب`,
      `الترويسة تقول ${declaredOpen} · الصفوف الفعلية ${open.length}`,
      `صحّح الترويسة إلى: **مفتوح:** ${open.length}`,
    )
  }
  if (closed.length !== declaredClosed) {
    add(
      'FAIL',
      `ISSUES.md — العدّاد «مُغلَق» يكذب`,
      `الترويسة تقول ${declaredClosed} · الصفوف الفعلية ${closed.length}`,
      `صحّح الترويسة إلى: **مُغلَق:** ${closed.length}`,
    )
  }

  // Duplicate ids — a reused id breaks rule #1 of the file
  const dupes = ids.filter((v, i) => ids.indexOf(v) !== i)
  if (dupes.length) {
    add('FAIL', 'ISSUES.md — معرّفات مكرّرة', `مكرّر: ${[...new Set(dupes)].join(', ')}`, 'القاعدة #1: معرّف لا يُعاد استخدامه أبدًا.')
  }
  return { open: open.length, closed: closed.length }
}

// ─────────────────────────────────────────────────────────────
// 3. STALE MAP — Graphify built from an older commit
// ─────────────────────────────────────────────────────────────
function checkGraph() {
  const report = read('graphify-out/GRAPH_REPORT.md')
  if (!report) {
    add('WARN', 'Graphify — لا يوجد رسم', 'graphify-out/GRAPH_REPORT.md غير موجود.', 'graphify build .')
    return
  }
  const m = report.match(/Built from commit:\s*`?([0-9a-f]{6,40})`?/i)
  if (!m) return add('WARN', 'Graphify — لا يمكن قراءة كوميت البناء', 'سطر «Built from commit» مفقود.', 'graphify update .')

  const head = git('rev-parse HEAD')
  const built = m[1]
  if (head.startsWith(built) || built.startsWith(head.slice(0, built.length))) return
  // `cat-file -t`, not `rev-parse <sha>^{commit}`: on Windows the shell is cmd.exe, where a caret escapes
  if (git(`cat-file -t ${built}`) !== 'commit') {
    return add('FAIL', 'Graphify — كوميت البناء مش في الريبو ده', `الرسم مبنيّ من ${built}، والكوميت ده مش موجود هنا.`, 'graphify update .')
  }

  // the snapshot the graph was built from against the one checked out, in the files `graphify update` reads: a commit
  // of memory files, docs or pictures leaves it nothing to write, so its stamp could never reach that commit (ISSUES §3),
  // and a merge of code the graph already read changes none of them
  const changed = graphedFiles(git(`diff --name-only ${built} HEAD`).split('\n').filter(Boolean))
  if (changed.length === 0) return
  const behind = git(`rev-list ${built}..HEAD`).split('\n').filter(Boolean).length
  add(
    behind > 0 ? 'FAIL' : 'WARN',
    `Graphify متأخّر بـ${behind} كوميت`,
    `الرسم مبنيّ من ${built} · الرأس ${head.slice(0, 8)} · ${changed.length} ملف كود اتغيّر:\n     ${changed.slice(0, 5).join('\n     ')}${changed.length > 5 ? `\n     … و${changed.length - 5} غيرها` : ''}`,
    'graphify update .  (تزايدي · بلا تكلفة API)',
  )
}

// ─────────────────────────────────────────────────────────────
// 4. FAKE DATE — the date moved but the content did not
// ─────────────────────────────────────────────────────────────
function checkDate() {
  const src = read('ISSUES.md')
  if (!src) return
  const m = src.match(/\*\*آخر تحديث:\*\*\s*(\d{4}-\d{2}-\d{2})/)
  if (!m) return
  const stated = m[1]
  const lastCommitDate = git('log -1 --format=%cs -- ISSUES.md')
  const dirty = git('status --porcelain -- ISSUES.md')

  if (!lastCommitDate || dirty) return // uncommitted edits in flight — nothing to compare yet

  if (stated > lastCommitDate) {
    add(
      'WARN',
      'ISSUES.md — التاريخ أحدث من آخر تعديل فعلي',
      `الملف يقول «${stated}» وآخر كوميت لمسه كان ${lastCommitDate}`,
      'إمّا أن التعديل لم يُكوميت، أو أن التاريخ حُدّث بلا محتوى.',
    )
  }
}

// ─────────────────────────────────────────────────────────────
// 5. UNCOMMITTED CODE without memory in the same working tree
// ─────────────────────────────────────────────────────────────
function checkWorkingTree() {
  const dirty = git('status --porcelain').split('\n').filter(Boolean)
  if (!dirty.length) return
  const paths = dirty.map((l) => l.slice(3).replace(/^"|"$/g, ''))
  const codeDirty = paths.filter((p) => CODE_PATHS.some((c) => p.startsWith(c)))
  const memDirty = paths.some((p) => ['ISSUES.md', 'CHANGELOG.md', 'DECISIONS.md', 'ROADMAP.md'].includes(p))
  if (codeDirty.length && !memDirty) {
    add(
      'WARN',
      'تعديلات كود غير مكوميتة بلا أي تحديث ذاكرة',
      `${codeDirty.length} ملف: ${codeDirty.slice(0, 4).join(' · ')}${codeDirty.length > 4 ? ' …' : ''}`,
      'قبل الكوميت: هل هذا التغيير يفتح بندًا أو يغلقه؟',
    )
  }
}

// ─────────────────────────────────────────────────────────────
// 6. UNREADABLE — a session block the journal cannot parse
// ─────────────────────────────────────────────────────────────
function checkSessionLog() {
  const src = read('REMASTER-PLAN/SESSION-LOG.md')
  if (!src) return
  for (const { heading, problems } of lintSessionLog(src)) {
    const more = problems.length > 5 ? `\n… و${problems.length - 5} غيرها` : ''
    add(
      'FAIL',
      `SESSION-LOG — كتلة لا تقرؤها اليومية: ${heading.replace(/^## /, '').slice(0, 60)}`,
      `${problems.slice(0, 5).join('\n')}${more}`,
      'اطوِ القيمة (>-) أو ضعها بين علامتي تنصيص — في كتلتك التي لم تُدفع بعد فقط؛ الكتلة المدفوعة لا تُعدَّل أبدًا (W-26).',
    )
  }
}

// ─────────────────────────────────────────────────────────────
// 7. UNSKILLED — a commit that does not say which skills its work loaded (ADR-179)
// ─────────────────────────────────────────────────────────────
function checkSkills() {
  if (!gitArgs(['rev-parse', '--verify', '--quiet', 'origin/main'])) {
    return add('WARN', 'Skills — origin/main غير معروف', 'مفيش أساس أقارن بيه كوميتات الفرع.', 'git fetch origin main')
  }
  // one record a commit: hash, author date, message, then the paths it touched, one a line
  const format = '--format=%x1e%h%x1f%aI%x1f%B%x1f'
  const log = gitArgs(['log', '--no-merges', '--name-only', format, 'origin/main..HEAD'])
  const commits = log
    .split('\x1e')
    .filter(Boolean)
    .map((record) => {
      const [hash, date, message, paths] = record.split('\x1f')
      return { hash, date, message: message.trim(), files: paths.split('\n').filter(Boolean) }
    })
  const known = new Set(
    readdirSync(resolve(ROOT, '.claude/skills'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory() || entry.isSymbolicLink())
      .map((entry) => entry.name),
  )
  const problems = skillProblems(commits, known)
  if (!problems.length) return
  const lines = problems.slice(0, 8).map((p) => `${p.hash} ${p.subject.slice(0, 50)}\n       ${p.problem}`)
  add(
    'FAIL',
    `Skills — ${problems.length} مشكلة في سطر المهارات`,
    `${lines.join('\n')}${problems.length > 8 ? `\n… و${problems.length - 8} غيرها` : ''}`,
    'زوّد السطر `Skills: …` في الكوميت اللي لسه مااتدفعش (git commit --amend أو rebase)، بالمهارات اللي اتحمّلت فعلًا (CLAUDE.md §15).',
  )
}

// ─────────────────────────────────────────────────────────────
// run
// ─────────────────────────────────────────────────────────────
const counts = checkIssueCounts()
checkSilence('ISSUES.md', THRESHOLD.ISSUES)
checkSilence('CHANGELOG.md', THRESHOLD.CHANGELOG)
checkGraph()
checkDate()
checkWorkingTree()
checkSessionLog()
checkSkills()

const fails = findings.filter((f) => f.level === 'FAIL')
const warns = findings.filter((f) => f.level === 'WARN')

const BAR = '─'.repeat(64)
console.log(`\n${BAR}\n  فحص طزاجة الذاكرة · memory-check\n${BAR}`)
console.log(`  الرأس: ${git('rev-parse --short HEAD') || '؟'}   الفرع: ${git('rev-parse --abbrev-ref HEAD') || '؟'}`)
if (counts) console.log(`  ISSUES.md: ${counts.open} مفتوح · ${counts.closed} مُغلَق`)
if (extra) console.log(extra)
console.log(BAR)

if (!findings.length) {
  console.log('\n  ✅ الذاكرة تطابق الكود. لا شيء متأخّر.\n')
  process.exit(0)
}

for (const f of findings) {
  const tag = f.level === 'FAIL' ? '❌ FAIL' : '⚠️  WARN'
  console.log(`\n  ${tag}  ${f.title}`)
  console.log(`     ${f.detail.split('\n').join('\n     ')}`)
  if (f.fix) console.log(`     ← ${f.fix}`)
}

console.log(`\n${BAR}`)
console.log(`  ${fails.length} فشل · ${warns.length} تحذير`)
console.log(BAR + '\n')

if (STRICT && fails.length) {
  console.log('  الدفع متوقّف. صحّح ما فوق، أو تجاوز بـ: git push --no-verify\n')
  process.exit(1)
}
process.exit(0)
