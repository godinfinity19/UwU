import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

import ts from 'typescript'
import { describe, expect, it } from 'vitest'

import { llmsText } from '@/app/_site/llms'
import { SITE_PAGE_META } from '@/app/_site/metadata'
import { SITE_META } from '@/app/_site/content'
import { landingJsonLd } from '@/app/_site/jsonld'
import { ARABIC_LETTER } from '@/test/script'

/**
 * Two rules about the product's words, read from the source itself (ADR-079).
 *
 *   1. The product's retired name — "broker", «سمسار» — is in no string the
 *      code holds. The product is the automation control plane.
 *   2. One version, one language. A string under an English name (`en`, `EN`,
 *      `CONTENT_EN`) carries no Arabic letter. A string under an Arabic name
 *      carries Latin only where Arabic has no form for it — a brand, a standard,
 *      an address, a scope, a key on the keyboard — or a «quoted» label of
 *      another product's screen, written the way that screen shows it. What is
 *      left is `ARABIC_DEBT`: it is named, and it can only shrink.
 *
 * Parsed with TypeScript rather than searched as text, so a comment never
 * counts and a string never hides in one.
 */

const SRC = fileURLToPath(new URL('..', import.meta.url))

/** Fixtures that stand for a customer's own data, which may be in any language. */
const CUSTOMER_DATA = ['app/design-preview/']

const RETIRED_NAME = [/\bbroker(?:s|ed|age)?\b/i, /سمسار|سمسرة/]

/**
 * The stories the Long to Shorts workflow makes are StoryX in English and «القصص إكس» in Arabic, the «إكس» the
 * brand's signature written in Arabic letters (the owner's word of 2026-12-05, ISSUES `W-153`): an Arabic version
 * never borrows «الستوريز», «ستوري» or the Latin StoryX, which is why StoryX is not among the names below.
 */
const BORROWED_STORIES = /ستوري/

/** A platform or a company spelled out in Arabic letters: in an Arabic sentence it is written as its owner writes it. */
const SPELLED_OUT = /فيسبوك|فيس بوك|[إا]نستجرام|[إا]نستغرام|يوتيوب|تيك ?توك|سناب ?شات|بنترست|فيميو|جوجل/

/** A legal page still spells platforms out: legal text changes only at the owner's word (ISSUES `ME-189`). It can only shrink. */
const SPELLED_OUT_DEBT = new Set(['app/(site)/data-deletion/page.tsx'])

/** Latin with no Arabic form: brands, companies, products, standards and keyboard keys. */
const NAMES = new Set([
  'UwUMat9', 'UwU', 'Technologies', 'LLC',
  'n8n', 'Make', 'Zapier', 'Albato',
  'Google', 'Microsoft', 'Meta', 'Facebook', 'Instagram', 'TikTok', 'YouTube',
  // Google's model, which sits in the writer's seat on our own account for now (ADR-137, ADR-150)
  'Gemini',
  // Google's watermark on every picture its model paints, named as Google names it (ADR-151)
  'SynthID',
  // the other platforms clips are meant to be published to (`lib/publishing/platforms.ts`, ADR-114 #8, ADR-135)
  'X', 'LinkedIn', 'Snapchat', 'Pinterest', 'Threads', 'Vimeo', 'Dailymotion', 'Reddit', 'Rumble',
  // the company behind Snapchat, named where the privacy policy says who receives a published clip
  'Snap',
  'Cloudflare', 'Workers', 'Supabase', 'Next.js', 'TypeScript',
  // Cloudflare's model platform, named as Cloudflare names it where the privacy policy says who hears the owner's file (PRD-60)
  'AI',
  // who holds our database and sends the sign-in mails, named as processors once the data is there (`privacy/data-home.ts`)
  'OVHcloud', 'Zoho',
  // the error tracker the privacy policy names as a processor (ADR-130); ClickHouse, the log store, is below
  'Sentry',
  // the companies that support us through their startup programs, and what they make (ADR-123, `_site/partners.ts`)
  'Anthropic', 'Claude', 'Cartesia', 'Sonic', 'ElevenLabs', 'Deemos', 'Hyper3D', 'Rodin', 'Meshy',
  'ClickHouse', 'Confluent', 'Apache', 'Kafka', 'Intercom', 'Fin', 'Blender', 'PBR',
  'Contabo', 'Discord', 'Postgres',
  'AES-256-GCM', 'HTTPS', 'TLS',
  // the picture formats a cover may be (ADR-117): standards, named as every phone and camera names them
  'JPEG', 'PNG',
  // the Creative Commons licences a Vimeo video may carry (ADR-136): standards, named by the codes every licence carries
  'CC', 'BY', 'BY-SA', 'BY-ND', 'BY-NC', 'BY-NC-SA', 'BY-NC-ND', 'CC0',
  'Enter', 'Esc',
  // the places a YouTube video's own file can come from, named as their makers name them (ADR-173, `content-repost/doors.ts`)
  'OneDrive', 'Dropbox', 'Drive', 'Takeout',
  // YouTube Studio, where a channel's owner downloads a copy of a video, named as Google names it
  'Studio',
])

/**
 * Latin common nouns still inside Arabic copy (ISSUES `PRD-15`). The Arabic
 * term for "API" changes the dashboard, the site and the legal pages together,
 * so it is one pass, not a word here and there. Remove a word when its last
 * use is translated — the test below fails while a listed word has no use left.
 */
const ARABIC_DEBT = new Set(['API', 'Webhook'])

/** Addresses, scopes, placeholders, markup and «quoted» labels: Latin that is not a word of the sentence. */
const NOT_WORDS = [
  /<[^>]*>/g, // markup in the legal prose
  /&\w+;/g,
  /\{\w*\}/g, // `{n}` placeholders, and the seams left by `${…}`
  /«[^»]*»/g, // another product's label, quoted as its screen shows it
  /https?:\/\/\S*/g,
  /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g,
  /\b[a-z]+:(?:read|write)\b/g, // engine permission scopes
  /\b[\w-]+(?:\.[a-z0-9-]+)+\.(?:com|net|org|io|dev)\b/g, // host names
]

type Version = 'en' | 'ar'
type Found = { readonly file: string; readonly text: string }

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) {
      if (path !== join(SRC, 'test')) sourceFiles(path, out)
    } else if (/\.tsx?$/.test(name) && !name.includes('.test.')) out.push(path)
  }
  return out
}

const FILES = sourceFiles(SRC).map((path) => ({
  // forward slashes on every system: the lists below name files as `app/…`, and on Windows `relative` answers `app\…`
  file: relative(SRC, path).split(sep).join('/'),
  source: ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true, path.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS),
}))

/** Every string the code holds, except the paths it imports from. */
function everyString(node: ts.Node, out: string[] = []): string[] {
  if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) return out
  if (ts.isStringLiteralLike(node) || ts.isJsxText(node)) out.push(node.text)
  else if (ts.isTemplateExpression(node)) out.push(node.head.text, ...node.templateSpans.map((span) => span.literal.text))
  ts.forEachChild(node, (child) => {
    everyString(child, out)
  })
  return out
}

/** `newsletter-signup`, `/pricing`, `mailto:` — a value the code compares or links to, not words a person reads. */
const isIdentifier = (text: string): boolean =>
  /^[a-z][a-zA-Z0-9]*(?:[-_.][a-zA-Z0-9]+)*$/.test(text) || /^\/[\w\-/#.]*$/.test(text) || /^(?:https?:|mailto:)/.test(text)

/** The words under a copy object: its strings and template text, never the code inside `${…}`. */
function copyOf(node: ts.Node, out: string[] = []): string[] {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
    if (!isIdentifier(node.text)) out.push(node.text)
  } else if (ts.isTemplateExpression(node)) {
    out.push([node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('{}'))
  } else if (ts.isObjectLiteralExpression(node)) {
    for (const property of node.properties) if (ts.isPropertyAssignment(property)) copyOf(property.initializer, out)
  } else if (ts.isArrayLiteralExpression(node)) {
    for (const element of node.elements) copyOf(element, out)
  } else if (ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isParenthesizedExpression(node)) {
    copyOf(node.expression, out)
  } else if (ts.isArrowFunction(node)) {
    // words that take something in: a page whose sentence depends on where the data lives
    copyOf(node.body, out)
  }
  return out
}

/** `en`, `EN`, `CONTENT_EN` → English; the same with `ar` → Arabic; anything else is not a version. */
function versionOf(name: ts.Node): Version | undefined {
  if (!ts.isIdentifier(name) && !ts.isStringLiteral(name)) return undefined
  if (/^(?:en|EN)$|_EN$/.test(name.text)) return 'en'
  if (/^(?:ar|AR)$|_AR$/.test(name.text)) return 'ar'
  return undefined
}

function versions(): Record<Version, Found[]> {
  const found: Record<Version, Found[]> = { en: [], ar: [] }
  for (const { file, source } of FILES) {
    if (CUSTOMER_DATA.some((dir) => file.startsWith(dir))) continue
    const visit = (node: ts.Node): void => {
      if ((ts.isVariableDeclaration(node) || ts.isPropertyAssignment(node)) && node.initializer) {
        const version = versionOf(node.name)
        if (version) {
          for (const text of copyOf(node.initializer)) found[version].push({ file, text })
          return
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return found
}

const VERSIONS = versions()

/** The Latin words left in an Arabic string once names of things and quoted labels are set aside. */
function latinWordsIn(text: string): string[] {
  const prose = NOT_WORDS.reduce((rest, pattern) => rest.replace(pattern, ' '), text)
  return (prose.match(/[A-Za-z][A-Za-z0-9.+-]*/g) ?? []).map((word) => word.replace(/[.+-]+$/, ''))
}

describe('the product’s name', () => {
  it('never says "broker" or «سمسار» — in either language, anywhere in the code', () => {
    const said = FILES.flatMap(({ file, source }) =>
      everyString(source)
        .filter((text) => RETIRED_NAME.some((name) => name.test(text)))
        .map((text) => `${file}: ${text.slice(0, 80)}`),
    )
    expect(said).toEqual([])
  })
})

describe('one version, one language', () => {
  it('finds the versions it checks — the message tables, the site, the legal pages', () => {
    const files = (version: Version) => new Set(VERSIONS[version].map((found) => found.file))
    for (const version of ['en', 'ar'] as const) {
      expect(files(version)).toContain('lib/messages.ts')
      expect(files(version)).toContain('app/_site/content.ts')
      expect(files(version)).toContain('app/(site)/terms/page.tsx')
    }
  })

  it('puts no Arabic letter in an English version', () => {
    const arabic = VERSIONS.en.filter(({ text }) => ARABIC_LETTER.test(text)).map(({ file, text }) => `${file}: ${text.slice(0, 80)}`)
    expect(arabic).toEqual([])
  })

  it('keeps the metadata, the llms.txt and the English structured data free of Arabic', () => {
    const english = [
      ...Object.values(SITE_META),
      ...Object.values(SITE_PAGE_META).flatMap((page) => [page.title, page.description]),
      llmsText(),
      JSON.stringify(landingJsonLd('en')),
    ]
    expect(english.filter((text) => ARABIC_LETTER.test(text))).toEqual([])
  })

  it('writes Latin in an Arabic version only for names, addresses and quoted labels — plus the listed debt', () => {
    const stray = VERSIONS.ar.flatMap(({ file, text }) =>
      latinWordsIn(text)
        .filter((word) => !NAMES.has(word) && !ARABIC_DEBT.has(word))
        .map((word) => `${file}: ${word} — ${text.slice(0, 60)}`),
    )
    expect(stray).toEqual([])
  })

  it('lists no debt that has already been paid', () => {
    const used = new Set(VERSIONS.ar.flatMap(({ text }) => latinWordsIn(text)))
    expect([...ARABIC_DEBT].filter((word) => !used.has(word))).toEqual([])
  })

  it('names a platform in an Arabic version as its owner writes it, never spelled out in Arabic letters', () => {
    const spelled = VERSIONS.ar
      .filter(({ file, text }) => SPELLED_OUT.test(text) && !SPELLED_OUT_DEBT.has(file))
      .map(({ file, text }) => `${file}: ${text.slice(0, 60)}`)
    expect(spelled).toEqual([])
  })

  it('names the stories in an Arabic version «القصص إكس» and «قصة», never a borrowed «ستوري»', () => {
    const borrowed = VERSIONS.ar.filter(({ text }) => BORROWED_STORIES.test(text)).map(({ file, text }) => `${file}: ${text.slice(0, 60)}`)
    expect(borrowed).toEqual([])
  })

  it('lists no spelled-out page that has already been written again', () => {
    const owing = new Set(VERSIONS.ar.filter(({ text }) => SPELLED_OUT.test(text)).map(({ file }) => file))
    expect([...SPELLED_OUT_DEBT].filter((file) => !owing.has(file))).toEqual([])
  })
})
