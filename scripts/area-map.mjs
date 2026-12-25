/**
 * The areas' check for memory-check (ADR-240): the map in docs/PRODUCT.md, the documents in docs/areas and the tree
 * say the same thing. A folder with no area is work nobody was told the rules of, and a path in a document that left
 * the tree sends its reader to nothing.
 *
 * What is read is the first column of each document's table "Where its code lives", and, for an area whose document
 * lives elsewhere, the last column of its row on the map. A path belongs to the longest claim that holds it, so a
 * document may name one file inside a neighbour's folder; the same path claimed twice is a contradiction.
 */

const MAP = 'docs/PRODUCT.md'
const MAP_HEADING = '## The areas'
const AREAS = 'docs/areas/'
const CODE_HEADING = '## Where its code lives'

/** The folders whose every subfolder belongs to one area. */
const DIVIDED = ['app/src/lib', 'app/src/app/(dashboard)', 'app/src/app/api', 'runtime', 'infra', 'addons']

/** The lines under a heading, up to the next one of its level; none when the text has no such heading. */
function sectionOf(text, heading) {
  const lines = text.split('\n')
  const start = lines.indexOf(heading)
  if (start === -1) return []
  const after = lines.slice(start + 1)
  const end = after.findIndex((line) => line.startsWith('## '))
  return end === -1 ? after : after.slice(0, end)
}

/** The rows of a section's tables, each as its trimmed cells. */
const rowsOf = (lines) =>
  lines
    .filter((line) => line.startsWith('| ') && !line.startsWith('| ---'))
    .map((row) => row.split('|').slice(1, -1).map((cell) => cell.trim()))

const pathsIn = (cell = '') => [...cell.matchAll(/`([^`]+)`/g)].map(([, path]) => path)

const isUnder = (path, folder) => path === folder || path.startsWith(`${folder}/`)

/** What a document of docs/areas says is its own. */
const claimsOf = (document, text) =>
  rowsOf(sectionOf(text, CODE_HEADING)).flatMap(([paths]) => pathsIn(paths).map((path) => ({ document, path })))

/** What the map gives to an area whose document lives elsewhere: that document's name, then its code. */
const claimsOnMap = (text) =>
  rowsOf(sectionOf(text, MAP_HEADING)).flatMap(([, documents, paths]) => {
    const [document] = pathsIn(documents)
    return document ? pathsIn(paths).map((path) => ({ document, path })) : []
  })

const linkedOnMap = (text) =>
  [...sectionOf(text, MAP_HEADING).join('\n').matchAll(/\]\((areas\/[^)#]+)/g)].map(([, link]) => `docs/${link}`)

const fail = (title, lines, fix) => (lines.length === 0 ? [] : [{ level: 'FAIL', title, detail: lines.join('\n'), fix }])

/** The documents and the map when they hold no table to read: silence here would pass for a clean tree. */
function judgeUnread(documents, mapText, claims) {
  const bare = documents.filter((document) => !claims.some((claim) => claim.document === document))
  const unread = linkedOnMap(mapText).length === 0 ? [MAP, ...bare] : bare
  return unread.flatMap((file) =>
    fail(
      `${file} — مفيهوش جدول المناطق`,
      [`المتوقّع: «${file === MAP ? MAP_HEADING : CODE_HEADING}» وتحته جدول.`],
      'رجّع العنوان والجدول زي بقية الملفات.',
    ),
  )
}

function judgeGone(claims, tracked) {
  const gone = claims.filter(({ path }) => !tracked.some((file) => isUnder(file, path)))
  return [...new Set(gone.map(({ document }) => document))].flatMap((document) =>
    fail(
      `${document} — مسار مش موجود في الريبو`,
      gone.filter((claim) => claim.document === document).map(({ path }) => path),
      'صحّح المسار في جدول الملف، أو شيله لو الكود اتشال.',
    ),
  )
}

function judgeShared(claims) {
  const paths = [...new Set(claims.map(({ path }) => path))]
  const shared = paths
    .map((path) => ({ path, owners: claims.filter((claim) => claim.path === path).map(({ document }) => document) }))
    .filter(({ owners }) => owners.length > 1)
  return fail(
    'مسار واحد في ملفين',
    shared.map(({ path, owners }) => `${path}: ${owners.join(' · ')}`),
    'سيبه في ملف واحد. لو جزء منه تبع الجار، اكتب الجزء بمساره الأطول.',
  )
}

function judgeUnowned(claims, tracked) {
  const folders = DIVIDED.flatMap((parent) =>
    tracked
      .filter((file) => isUnder(file, parent))
      .map((file) => file.slice(parent.length + 1).split('/'))
      .filter((parts) => parts.length > 1)
      .map(([folder]) => `${parent}/${folder}`),
  )
  const unowned = [...new Set(folders)].filter((folder) => !claims.some(({ path }) => isUnder(folder, path)))
  return fail(
    'فولدر مالوش منطقة',
    unowned.sort(),
    `ضيفه في جدول «${CODE_HEADING.slice(3)}» بتاع المنطقة اللي بتحكمه (${MAP}).`,
  )
}

function judgeLinks(documents, mapText) {
  const linked = linkedOnMap(mapText)
  if (linked.length === 0) return []
  return [
    ...fail(
      'ملف منطقة مش على الخريطة',
      documents.filter((document) => !linked.includes(document)),
      `ضيف له سطر في ${MAP}، «${MAP_HEADING.slice(3)}».`,
    ),
    ...fail(
      'الخريطة بتشاور على ملف مش موجود',
      linked.filter((document) => !documents.includes(document)),
      `صحّح الرابط في ${MAP}.`,
    ),
  ]
}

/**
 * Every contradiction between the map, the areas' documents and the tree.
 *
 * @param {{ tracked: string[], read: (path: string) => string | null }} tree the files git tracks, from the
 *   repository's top, and how one is read (null when it is not there)
 * @returns {{ level: 'FAIL', title: string, detail: string, fix: string }[]}
 */
export function judgeAreas({ tracked, read }) {
  const documents = tracked.filter((path) => path.startsWith(AREAS) && path.endsWith('.md'))
  const mapText = read(MAP) ?? ''
  const claims = [...documents.flatMap((document) => claimsOf(document, read(document) ?? '')), ...claimsOnMap(mapText)]
  return [
    ...judgeUnread(documents, mapText, claims),
    ...judgeLinks(documents, mapText),
    ...judgeGone(claims, tracked),
    ...judgeShared(claims),
    ...judgeUnowned(claims, tracked),
  ]
}
