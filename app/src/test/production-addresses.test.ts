import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

/**
 * A page never names a production address by constant (ADR-101).
 *
 * The same code runs as production and as the development environment, on
 * different hosts. A link written as `https://dashboard.uwumat9.com/signup`
 * sends a visitor of the development site to production without a word, and
 * the two look the same. Where a deployment's own pages live is asked of the
 * deployment (`lib/urls.ts`). The one file that spells production's addresses
 * is the one that states the site's identity to the web, and only the files
 * that describe the site to crawlers may import those constants from it:
 * canonical links, structured data, `llms.txt`.
 *
 * Parsed with TypeScript rather than searched as text, so a comment never
 * counts. A template is read with each `${…}` as one letter and a `+` of
 * strings as one string, so an address assembled from parts is still an
 * address. An e-mail address and the cookie domain (`.uwumat9.com`) are not
 * links and are not matched.
 */

const APP = fileURLToPath(new URL('../..', import.meta.url))
const ROOTS = ['src', 'worker']
const FILES_AT_THE_TOP = ['next.config.mjs', 'open-next.config.ts']

/** A link to production: with a scheme or protocol-relative. */
const PRODUCTION_ADDRESS = /(?:https?:)?\/\/(?:[a-z0-9-]+\.)*uwumat9\.com(?![a-z0-9-])/i
/** A string that is nothing but one of production's hosts, to be joined into an address later. */
const PRODUCTION_HOST = /^(?:[a-z0-9-]+\.)*uwumat9\.com$/i

/** The site's identity on the web: the only file that spells production's addresses. */
const IDENTITY = ['src/lib/seo/crawlers.ts']
/** The constants that carry those addresses, and the files that describe the site to crawlers and may use them. */
const IDENTITY_NAMES = new Set(['SITE_ORIGIN', 'DASHBOARD_ORIGIN', 'siteUrl'])
const IDENTITY_USERS = ['src/app/_site/jsonld.ts', 'src/app/_site/llms.ts', 'src/app/layout.tsx']

/** Files written by a tool, not by hand: `wrangler types` copies production's variables into one. */
const GENERATED = new Set(['worker/worker-configuration.d.ts'])

const relativeName = (path: string): string => relative(APP, path).split(sep).join('/')

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) sourceFiles(path, out)
    else if (/\.(?:tsx?|m?js|json)$/.test(name) && !name.includes('.test.') && !GENERATED.has(relativeName(path))) out.push(path)
  }
  return out
}

const ALL_FILES = [...ROOTS.flatMap((root) => sourceFiles(join(APP, root))), ...FILES_AT_THE_TOP.map((name) => join(APP, name))]

/** The text of a template or a `+` of strings, each part that is not a string read as one letter. */
function assembled(node: ts.Expression): string {
  if (ts.isStringLiteralLike(node)) return node.text
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span) => `x${span.literal.text}`).join('')
  if (ts.isParenthesizedExpression(node)) return assembled(node.expression)
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return assembled(node.left) + assembled(node.right)
  return 'x'
}

/** Every piece of text a source file holds as a value, whole and assembled. */
function textsOfSource(text: string, fileName: string): string[] {
  if (fileName.endsWith('.json')) return [text]
  const kind = fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : fileName.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, kind)
  const texts: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) texts.push(node.text)
    else if (ts.isTemplateExpression(node)) texts.push(assembled(node))
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken && !ts.isBinaryExpression(node.parent)) {
      texts.push(assembled(node))
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return texts
}

const namesProduction = (text: string): boolean => PRODUCTION_ADDRESS.test(text) || PRODUCTION_HOST.test(text.trim())

/** The names a file imports from `lib/seo/crawlers`. */
function identityImports(text: string, fileName: string): string[] {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true)
  return source.statements.flatMap((statement) => {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) return []
    if (!/(?:^@\/lib\/seo\/crawlers|\/seo\/crawlers)$/.test(statement.moduleSpecifier.text)) return []
    const bindings = statement.importClause?.namedBindings
    return bindings && ts.isNamedImports(bindings) ? bindings.elements.map((element) => (element.propertyName ?? element.name).text) : []
  })
}

describe('production addresses in the code', () => {
  it('are spelled only where the site states its identity', () => {
    const naming = ALL_FILES.filter((path) => textsOfSource(readFileSync(path, 'utf8'), path).some(namesProduction)).map(relativeName).sort()
    expect(naming).toEqual(IDENTITY)
  })

  it('are used only by the files that describe the site to crawlers', () => {
    const users = ALL_FILES.filter((path) => /\.tsx?$/.test(path))
      .filter((path) => identityImports(readFileSync(path, 'utf8'), path).some((name) => IDENTITY_NAMES.has(name)))
      .map(relativeName)
      .sort()
    expect(users).toEqual(IDENTITY_USERS)
  })

  it('are found however they are written', () => {
    const found = (code: string): boolean => textsOfSource(code, 'probe.tsx').some(namesProduction)
    expect(found(`const a = 'https://dashboard.uwumat9.com/signup'`)).toBe(true)
    expect(found(`const a = '//dashboard.uwumat9.com/signup'`)).toBe(true)
    expect(found('const a = `https://${sub}.uwumat9.com/signup`')).toBe(true)
    expect(found(`const a = 'https://' + 'dashboard.uwumat9.com'`)).toBe(true)
    expect(found(`const a = 'https://' + (host + '.uwumat9.com')`)).toBe(true)
    expect(found(`const a = ('https://dashboard.' + 'uwumat9') + '.com/signup'`)).toBe(true)
    expect(found(`const host = 'dashboard.uwumat9.com'`)).toBe(true)
    expect(found(`const a = <a href="https://uwumat9.com">x</a>`)).toBe(true)
    expect(found(`const a = <p>Go to https://uwumat9.com today</p>`)).toBe(true)
  })

  it('pass over an e-mail address, the cookie domain, and a name that only resembles one', () => {
    const found = (code: string): boolean => textsOfSource(code, 'probe.ts').some(namesProduction)
    expect(found(`const a = 'Support@UwUMat9.com'`)).toBe(false)
    expect(found(`const a = '.uwumat9.com'`)).toBe(false)
    expect(found(`const a = 'uwumat9-app-dev'`)).toBe(false)
    expect(found(`// https://uwumat9.com in a comment\nconst a = 1`)).toBe(false)
  })

  it('read the imports of the identity constants, renamed or not', () => {
    expect(identityImports(`import { SITE_ORIGIN as origin, other } from '@/lib/seo/crawlers'`, 'probe.ts')).toEqual(['SITE_ORIGIN', 'other'])
    expect(identityImports(`import { siteUrl } from '../lib/seo/crawlers'`, 'probe.ts')).toEqual(['siteUrl'])
    expect(identityImports(`import { siteUrl } from '@/lib/seo/other'`, 'probe.ts')).toEqual([])
  })
})
