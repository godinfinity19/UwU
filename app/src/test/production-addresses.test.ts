import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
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
 * deployment (`lib/urls.ts`); the zone its older cookies are taken back from
 * is configured (`COOKIE_DOMAIN`).
 * The one file that spells production's names is the one that states the
 * site's identity to the web, and only the files that describe the site to
 * crawlers may import those constants from it: canonical links, structured
 * data, `robots.txt`, the sitemap, `llms.txt`.
 *
 * Code is parsed with TypeScript rather than searched as text, so a comment
 * never counts. A template is read with each `${…}` as one letter and a `+` of
 * strings as one string, so an address assembled from parts is still an
 * address. Every other file (`public/`, JSON) is read as text. An e-mail
 * address is not a production name.
 */

const APP = fileURLToPath(new URL('../..', import.meta.url))
const ROOTS = ['src', 'worker', 'public']
const FILES_AT_THE_TOP = ['next.config.mjs', 'open-next.config.ts']
const CRAWLERS = join(APP, 'src', 'lib', 'seo', 'crawlers')

/**
 * A production name anywhere in a text: a link with a scheme or
 * protocol-relative, a bare host, a host in a sentence, the zone written as a
 * cookie domain. Not an e-mail address: nothing is matched right after an `@`.
 */
const PRODUCTION_NAME = /(?<![@\w-])(?:[a-z0-9-]+\.)*uwumat9\.com(?![a-z0-9-])/i

/** Code is parsed; every other file that is not binary is read as text, extensionless ones included. */
const CODE = /\.[cm]?[jt]sx?$/
const BINARY = /\.(?:png|jpe?g|gif|webp|webm|avif|ico|woff2?|ttf|otf|eot|mp[34]|wav|ogg|pdf|zip|gz|br|wasm)$/i
/** An e-mail address, set aside before a text is searched: `mail.uwumat9.com` after an `@` is a mailbox, not a link. */
const MAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g

/** The site's identity on the web: the only file that spells production's names. */
const IDENTITY = ['src/lib/seo/crawlers.ts']
/** The exports of that file that carry production's addresses, and the files that describe the site to crawlers and may use them. */
const IDENTITY_NAMES = new Set(['SITE_ORIGIN', 'DASHBOARD_ORIGIN', 'siteUrl', 'sitemapEntries', 'robotsFor'])
const IDENTITY_USERS = ['src/app/_site/jsonld.ts', 'src/app/_site/llms.ts', 'src/app/layout.tsx', 'src/app/robots.ts', 'src/app/sitemap.ts']

/** Files written by a tool, not by hand: `wrangler types` copies production's variables into one. */
const GENERATED = new Set(['worker/worker-configuration.d.ts'])

const relativeName = (path: string): string => relative(APP, path).split(sep).join('/')

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) sourceFiles(path, out)
    else if (!BINARY.test(name) && !name.includes('.test.') && !GENERATED.has(relativeName(path))) out.push(path)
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

const scriptKind = (fileName: string): ts.ScriptKind =>
  fileName.endsWith('.tsx') ? ts.ScriptKind.TSX : fileName.endsWith('.ts') ? ts.ScriptKind.TS : ts.ScriptKind.JS

/**
 * A file parsed once and kept: both checks below read the whole tree, and parsing it twice put the first check past
 * vitest's five seconds once the tree had grown (ISSUES `W-102`). Probes pass their own text and are never kept.
 */
const PARSED = new Map<string, ts.SourceFile>()
function parsed(text: string, fileName: string): ts.SourceFile {
  const kept = PARSED.get(fileName)
  if (kept && kept.text === text) return kept
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, true, scriptKind(fileName))
  if (ALL_FILES.includes(fileName)) PARSED.set(fileName, source)
  return source
}

/** Every piece of text a file holds: in code, its values, whole and assembled; anything else, as it is. */
function textsOfSource(text: string, fileName: string): string[] {
  if (!CODE.test(fileName)) return [text]
  const source = parsed(text, fileName)
  const texts: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isRegularExpressionLiteral(node)) texts.push(node.text)
    else if (ts.isTemplateExpression(node)) texts.push(assembled(node))
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken && !ts.isBinaryExpression(node.parent)) {
      texts.push(assembled(node))
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return texts
}

/** Where a module specifier points: the alias, a path from app/ (`baseUrl`), or a relative path; null for a package. */
function targetOf(specifier: string, fromFile: string): string | null {
  if (specifier.startsWith('@/')) return join(APP, 'src', specifier.slice(2))
  if (specifier.startsWith('src/')) return join(APP, specifier)
  if (specifier.startsWith('.')) return join(dirname(fromFile), specifier)
  return null
}

/** Whether a module specifier names `lib/seo/crawlers`. */
function isCrawlers(specifier: string, fromFile: string): boolean {
  return targetOf(specifier, fromFile)?.replace(/\.[cm]?[jt]sx?$/, '') === CRAWLERS
}

/** The names a file takes from `lib/seo/crawlers`, by import or re-export; `*` for all of them at once. */
function identityImports(text: string, fileName: string): string[] {
  const source = parsed(text, fileName)
  const names: string[] = []
  const visit = (node: ts.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      if (isCrawlers(node.moduleSpecifier.text, fileName)) {
        const bindings = ts.isImportDeclaration(node) ? node.importClause?.namedBindings : node.exportClause
        if (!bindings || ts.isNamespaceImport(bindings) || ts.isNamespaceExport(bindings)) names.push('*')
        else for (const element of bindings.elements) names.push((element.propertyName ?? element.name).text)
      }
    } else if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const [argument] = node.arguments
      if (argument && ts.isStringLiteralLike(argument) && isCrawlers(argument.text, fileName)) names.push('*')
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return names
}

/** Whether a text names production, once a regular expression's `\.` is read as a dot and e-mail addresses are set aside. */
const namesProduction = (text: string): boolean => PRODUCTION_NAME.test(text.replace(/\\\./g, '.').replace(MAIL, ' '))
const takesIdentity = (names: string[]): boolean => names.some((name) => name === '*' || IDENTITY_NAMES.has(name))

/** The two checks that parse every file of the tree: their time grows with it, so they are given a budget of their own. */
const WHOLE_TREE = { timeout: 20_000 }

describe('production names in the code', () => {
  it('are spelled only where the site states its identity', WHOLE_TREE, () => {
    const naming = ALL_FILES.filter((path) => textsOfSource(readFileSync(path, 'utf8'), path).some(namesProduction)).map(relativeName).sort()
    expect(naming).toEqual(IDENTITY)
  })

  it('are used only by the files that describe the site to crawlers', WHOLE_TREE, () => {
    const users = ALL_FILES.filter((path) => CODE.test(path))
      .filter((path) => takesIdentity(identityImports(readFileSync(path, 'utf8'), path)))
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
    expect(found(`const zone = '.uwumat9.com'`)).toBe(true)
    expect(found(`const a = <a href="https://uwumat9.com">x</a>`)).toBe(true)
    expect(found(`const a = <p>Go to https://uwumat9.com today</p>`)).toBe(true)
    expect(found(`const a = <p>Sign in at dashboard.uwumat9.com</p>`)).toBe(true)
    expect(textsOfSource('{"home": "https://uwumat9.com"}', 'manifest.json').some(namesProduction)).toBe(true)
    expect(found('const onDashboard = /^dashboard\\.uwumat9\\.com$/.test(host)')).toBe(true)
    expect(found("const pattern = new RegExp('dashboard\\\\.uwumat9\\\\.com')")).toBe(true)
    expect(textsOfSource('Canonical: https://uwumat9.com/.well-known/security.txt', 'security').some(namesProduction)).toBe(true)
  })

  it('pass over an e-mail address, a name that only resembles one, and a comment', () => {
    const found = (code: string): boolean => textsOfSource(code, 'probe.ts').some(namesProduction)
    expect(found(`const a = 'Support@UwUMat9.com'`)).toBe(false)
    expect(found(`const a = 'noreply@mail.uwumat9.com'`)).toBe(false)
    expect(found(`const a = 'uwumat9-app-dev'`)).toBe(false)
    expect(found(`const a = 'notuwumat9.com'`)).toBe(false)
    expect(found(`// https://uwumat9.com in a comment\nconst a = 1`)).toBe(false)
  })

  it('are looked for everywhere a deployment reads them: its code, its Worker, its public files and its configuration', () => {
    const read = new Set(ALL_FILES.map(relativeName))
    for (const name of ['src/middleware.ts', 'src/lib/messages.ts', 'worker/index.ts', 'public/_headers', 'next.config.mjs', 'open-next.config.ts']) {
      expect(read.has(name), name).toBe(true)
    }
  })

  it('count a file that takes everything from the identity file as one that uses it', () => {
    expect(takesIdentity(['*'])).toBe(true)
    expect(takesIdentity(['SITE_ORIGIN'])).toBe(true)
    expect(takesIdentity(['SitePath', 'SITE_PATHS'])).toBe(false)
  })

  it('are taken from the identity file however it is imported', () => {
    const takes = (code: string, from: string): string[] => identityImports(code, join(APP, ...from.split('/')))
    expect(takes(`import { SITE_ORIGIN as origin, other } from '@/lib/seo/crawlers'`, 'src/app/probe.ts')).toEqual(['SITE_ORIGIN', 'other'])
    expect(takes(`import { siteUrl } from '../lib/seo/crawlers'`, 'src/app/probe.ts')).toEqual(['siteUrl'])
    expect(takes(`import { siteUrl } from './crawlers'`, 'src/lib/seo/probe.ts')).toEqual(['siteUrl'])
    expect(takes(`export { DASHBOARD_ORIGIN } from '@/lib/seo/crawlers'`, 'src/app/probe.ts')).toEqual(['DASHBOARD_ORIGIN'])
    expect(takes(`export * from '@/lib/seo/crawlers'`, 'src/app/probe.ts')).toEqual(['*'])
    expect(takes(`import * as seo from '@/lib/seo/crawlers'`, 'src/app/probe.ts')).toEqual(['*'])
    expect(takes(`const seo = await import('@/lib/seo/crawlers')`, 'src/app/probe.ts')).toEqual(['*'])
    expect(takes(`const seo = require('@/lib/seo/crawlers')`, 'src/app/probe.ts')).toEqual(['*'])
    expect(takes(`import { siteUrl } from 'src/lib/seo/crawlers'`, 'src/app/probe.ts')).toEqual(['siteUrl'])
    expect(takes(`import { siteUrl } from '@/lib/seo/other'`, 'src/app/probe.ts')).toEqual([])
    expect(takes(`import { siteUrl } from './crawlers'`, 'src/app/probe.ts')).toEqual([])
  })
})
