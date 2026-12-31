import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import type { ReactElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { GOOGLE_SIGN_IN_COOKIE } from '@/lib/auth/google-sign-in'
import { DELETE_AFTER_MS } from '@/lib/automation/kept-facts'
import { factsOf } from '@/lib/automation/sources'
import { EDITOR_PROVIDERS, type EditorProvider } from '@/lib/editor/port'
import { portabilityConsentUrl } from '@/lib/google-portability'
import { LOCALE_COOKIE } from '@/lib/i18n'
import { ORG_COOKIE } from '@/lib/org/active'
import { CHANNELS } from '@/lib/publishing/channels'
import type { Delivery } from '@/lib/publishing/channels/types'
import { COPY_LIFE_MS, FORGET_AFTER_MS } from '@/lib/publishing/freshness'
import { IDENTITY_EVERY_MS } from '@/lib/publishing/identity'
import { META_PICK_COOKIE, META_STATE_COOKIE } from '@/lib/publishing/meta-flow'
import {
  defaultFacebook,
  defaultInstagram,
  defaultPinterest,
  defaultSnapchat,
  defaultTikTokOptions,
  defaultVimeo,
  defaultX,
  defaultYouTube,
} from '@/lib/publishing/options/defaults'
import { PLATFORM_REGISTRY } from '@/lib/publishing/platforms'
import { revokesOnDisconnect, SIGN_IN_COOKIE, SIGN_IN_PLATFORMS } from '@/lib/publishing/sign-in'
import { SESSION_COOKIE_NAME } from '@/lib/supabase/session-cookie'
import { KEPT_ANSWER_MS } from '@/lib/vault-functions/ledger'
import type { PublishingPlatform } from '@/types/db'

import { COOKIE_ROWS } from './cookies/cookies-view'
import DataDeletionPage from './data-deletion/page'
import PrivacyPage from './privacy/page'
import TermsPage from './terms/page'

/**
 * The legal pages say what the code does, in both languages (ISSUES `PRD-24`; `ME-102`, `ME-138`, `ME-140`): every
 * platform the product publishes to is named in the privacy policy; Disconnect is said to withdraw our access exactly
 * where the platform's sign-in has a revoke; what YouTube's API Services policies ask of the privacy policy and the
 * terms is there (III.A.1 and III.A.2, read 2026-11-18); and every cookie the code sets has its row in the cookie
 * policy. A platform built, a revoke written or a cookie added without its words fails here, before a deploy can make
 * a page untrue. The same holds for the writer (ADR-137, ADR-138): whoever hears a clip in the editor's seat is named
 * where the policy says what the writer sends, and where it says what leaves an engine (`ME-187`). That the clip is
 * all that is sent is held at the action that sends it (`workflows/editor-actions.test.ts`). And for what YouTube
 * tells us: every fact kept of a channel's videos has its words, and the days the policy names are the code's own.
 */

type Prose = { readonly en: string; readonly ar: string }
type Version = keyof Prose

/** The two versions a legal page hands to its reader (`BilingualProse` inside `SitePageShell`). */
function proseOf(page: () => unknown): Prose {
  const shell = page() as ReactElement<{ children: ReactElement<Prose> }>
  return shell.props.children.props
}

const PRIVACY = proseOf(PrivacyPage)
const DELETION = proseOf(DataDeletionPage)
const TERMS = proseOf(TermsPage)
const VERSIONS = ['en', 'ar'] as const satisfies readonly Version[]
const DAY = 24 * 60 * 60_000

/** Every platform the product publishes to. */
const PUBLISHED_TO = Object.values(PLATFORM_REGISTRY)
  .filter((platform) => platform.state === 'built')
  .map((platform) => platform.name)
/** The platforms whose grant Disconnect asks to withdraw. */
const WITHDRAWN = SIGN_IN_PLATFORMS.filter(revokesOnDisconnect).map((platform) => PLATFORM_REGISTRY[platform].name)

/** The addresses YouTube's API Services policies name, written as they ask (III.A.1, III.A.2). */
const YOUTUBE_TERMS = 'https://www.youtube.com/t/terms'
const GOOGLE_PRIVACY = 'https://www.google.com/policies/privacy'
const GOOGLE_PERMISSIONS = 'https://security.google.com/settings/security/permissions'

/** The words that say Disconnect asks a platform to withdraw our access. */
const WITHDRAW_SAID: Record<Version, string> = { en: 'asks the platform to withdraw our access', ar: 'أن تسحب وصولنا' }

/** The privacy policy's item on what is kept for each account connected to publish to. */
const KEPT_FOR_PUBLISHING: Record<Version, RegExp> = {
  en: /<li><strong>Publishing accounts:<\/strong>([\s\S]*?)<\/li>/,
  ar: /<li><strong>حسابات النشر:<\/strong>([\s\S]*?)<\/li>/,
}

/**
 * Who a clip is sent to while each provider sits in the editor's seat: the company, and the name its service goes by.
 * A provider seated without an entry here does not compile; one that sends a clip to nobody outside names nobody.
 */
type Hearer = { readonly company: string; readonly service: string }
const HEARS_FOR: Record<EditorProvider, Hearer | null> = { gemini: { company: 'Google', service: 'Gemini' } }
const HEARERS = EDITOR_PROVIDERS.map((provider) => HEARS_FOR[provider]).filter((hearer): hearer is Hearer => hearer !== null)

/** The privacy policy's paragraph on the writer. */
const WRITER_SAID: Record<Version, RegExp> = {
  en: /<p><strong>The writer:<\/strong>([\s\S]*?)<\/p>/,
  ar: /<p><strong>الكاتب:<\/strong>([\s\S]*?)<\/p>/,
}

/** The privacy policy's paragraph on what leaves an engine: the data of a run never, a clip when its owner asks. */
const LEAVES_SAID: Record<Version, RegExp> = {
  en: /<p>We do <strong>not<\/strong> request or store the data your workflows process\.([\s\S]*?)<\/p>/,
  ar: /<p><strong>لا<\/strong> نطلب البيانات التي تعالجها مساراتك ولا نخزّنها\.([\s\S]*?)<\/p>/,
}

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** A brand named as a word of its own, so "X" is the platform and never a letter inside another word. */
const names = (text: string, brand: string): boolean =>
  new RegExp(`(?<![A-Za-z0-9_])${escaped(brand)}(?![A-Za-z0-9_])`).test(text)

/** A page's sentences: its inline markup dropped, a block, a full stop or a semicolon ending each one. */
function sentencesOf(html: string): string[] {
  return html
    .replace(/<\/?(?:strong|em|a|span)\b[^>]*>/g, '')
    .split(/<[^>]+>|(?<=[.;])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean)
}

const sorted = (list: readonly string[]): string[] => [...list].sort()

describe('the privacy policy', () => {
  it('names every platform the product publishes to where it says what it keeps for publishing, in both languages', () => {
    for (const version of VERSIONS) {
      const item = PRIVACY[version].match(KEPT_FOR_PUBLISHING[version])?.[1] ?? ''
      expect(item, version).not.toBe('')
      expect(
        PUBLISHED_TO.filter((brand) => !names(item, brand)),
        version,
      ).toEqual([])
    }
  })

  it('never says the product does not connect to a platform', () => {
    expect(PRIVACY.en).not.toMatch(/does not connect/i)
    expect(PRIVACY.ar).not.toMatch(/لا يتصل/)
  })

  it("says what YouTube's API Services policies ask: the API named, Google's privacy policy, the revoke page, the terms and how to reach us", () => {
    for (const version of VERSIONS) {
      expect(PRIVACY[version], version).toContain('YouTube API Services')
      for (const address of [GOOGLE_PRIVACY, GOOGLE_PERMISSIONS, YOUTUBE_TERMS]) {
        expect(PRIVACY[version], `${version} ${address}`).toContain(`href="${address}"`)
      }
      expect(PRIVACY[version], version).toContain('href="mailto:Support@UwUMat9.com"')
    }
  })
})

/**
 * Where a workspace's data lives (`privacy/data-home.ts`), and what else our server is said to run: that follows where
 * requests are sent while the page is drawn.
 */
describe("the house of a workspace's data, on the privacy policy", () => {
  const OWN = {
    en: [
      'encrypted backups of our database',
      '<strong>Zoho</strong> (the mailbox that sends our sign-in emails)',
      'we delete the last copy left there within 7 days of the move',
      `We keep encrypted backups of our database for up to ${COPY_LIFE_MS / DAY} days`,
    ],
    ar: [
      'ونسخ احتياطية مشفّرة من قاعدة بياناتنا',
      '<strong>Zoho</strong> (البريد الذي يرسل رسائل تسجيل الدخول)',
      'ونحذف آخر نسخة باقية هناك خلال 7 أيام من النقل',
      `نحتفظ بنسخ احتياطية مشفّرة من قاعدة بياناتنا لمدة أقصاها ${COPY_LIFE_MS / DAY} أيام`,
    ],
  }
  /** What our server is said to run: the data alone, or the dashboard with it. */
  const DATA_ALONE = {
    en: '<strong>OVHcloud</strong> (the servers in Germany that run our database and sign-in)',
    ar: '<strong>OVHcloud</strong> (الخوادم التي تعمل عليها قاعدة بياناتنا وتسجيل الدخول، في ألمانيا)',
  }
  const DASHBOARD_TOO = {
    en: '<strong>OVHcloud</strong> (the servers in Germany that run our database, sign-in and dashboard)',
    ar: '<strong>OVHcloud</strong> (الخوادم التي تعمل عليها قاعدة بياناتنا وتسجيل الدخول ولوحة التحكم، في ألمانيا)',
  }

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('is our own server, with who sends its mails and how long its backups last', () => {
    const prose = proseOf(PrivacyPage)
    for (const version of VERSIONS) for (const words of OWN[version]) expect(prose[version], version).toContain(words)
  })

  it.each([
    ['requests stay with the Worker', 'worker', 'https://origin.example.test'],
    ['nothing says where they go', '', 'https://origin.example.test'],
    ['our server is asked for without an address it can be reached at', 'ovh', ''],
  ])('says our server runs the data alone while %s', (_why, home, address) => {
    vi.stubEnv('API_HOME', home)
    vi.stubEnv('API_ORIGIN_URL', address)
    const prose = proseOf(PrivacyPage)
    for (const version of VERSIONS) {
      expect(prose[version], version).toContain(DATA_ALONE[version])
      expect(prose[version], version).not.toContain(DASHBOARD_TOO[version])
    }
  })

  it('says it runs the dashboard too from the moment requests are sent there', () => {
    vi.stubEnv('API_HOME', 'ovh')
    vi.stubEnv('API_ORIGIN_URL', 'https://origin.example.test')
    const prose = proseOf(PrivacyPage)
    for (const version of VERSIONS) {
      expect(prose[version], version).toContain(DASHBOARD_TOO[version])
      expect(prose[version], version).not.toContain(DATA_ALONE[version])
    }
  })

  it('leaves no hole where the words are set in', () => {
    const prose = proseOf(PrivacyPage)
    for (const version of VERSIONS) expect(prose[version], version).not.toMatch(/undefined|\[object|=>/)
  })
})

describe('a program a customer authorized, on the privacy policy', () => {
  /** What goes to the model, and how long the code keeps what came back (`lib/vault-functions/ledger.ts`). */
  const SAID: Record<Version, RegExp> = {
    en: /When a program you authorize asks for the best moments of a video, the caption lines of a short excerpt are sent to the writing model\. We keep the chosen moments and their short reasons for seven days\./,
    ar: /عندما يطلب برنامج سمحتَ له أفضلَ اللحظات في فيديو، تُرسَل سطور الترجمة من مقطع قصير إلى نموذج الكتابة\. ونحتفظ باللحظات المختارة وأسبابها القصيرة سبعة أيام\./,
  }
  /** What closes the list of what is sent, so whatever is sent stands before it. */
  const THAT_IS_ALL: Record<Version, string> = { en: 'That is all of yours that is sent', ar: 'وهذا كل ما يُرسَل مما يخصّك' }

  it('says what is sent for it and how long the answer is kept, before the words that close that list', () => {
    expect(KEPT_ANSWER_MS / (24 * 60 * 60_000)).toBe(7)
    for (const version of VERSIONS) {
      const said = PRIVACY[version].search(SAID[version])
      expect(said, version).toBeGreaterThan(-1)
      expect(said, version).toBeLessThan(PRIVACY[version].indexOf(THAT_IS_ALL[version]))
    }
  })
})

describe('what YouTube tells us, on the privacy policy', () => {
  /** The item on the videos of a connected channel, and the one on a channel whose access stopped. */
  const VIDEOS_SAID: Record<Version, RegExp> = {
    en: /<li><strong>Your channel's videos:<\/strong>([\s\S]*?)<\/li>/,
    ar: /<li><strong>فيديوهات قناتك:<\/strong>([\s\S]*?)<\/li>/,
  }
  const FALLEN_SAID: Record<Version, RegExp> = {
    en: /<li>(If our access to a YouTube channel stops working[\s\S]*?)<\/li>/,
    ar: /<li>(إذا توقّف وصولنا إلى قناة YouTube[\s\S]*?)<\/li>/,
  }
  /** The words that name each fact kept of a video; what decides whether clips can be made from it is said as one. */
  const FACT_SAID: Record<string, Prose> = {
    title: { en: 'title', ar: 'وعنوانه' },
    seconds: { en: 'length', ar: 'ومدّته' },
    published_at: { en: 'publication time', ar: 'ووقت نشره' },
    privacy: { en: 'who may watch them', ar: 'ومن يمكنه مشاهدته' },
    eligibility: { en: 'whether clips can be made from them', ar: 'وهل يمكن أن تُصنع منه مقاطع' },
    upload_status: { en: 'whether clips can be made from them', ar: 'وهل يمكن أن تُصنع منه مقاطع' },
    live: { en: 'whether clips can be made from them', ar: 'وهل يمكن أن تُصنع منه مقاطع' },
  }
  /** Ours, not YouTube's: the list's order, which is the publication time and the id, and when the facts were read. */
  const OURS = ['list_key', 'facts_at']

  it('names every fact kept of a channel’s videos, and the thirty days the code keeps them under', () => {
    const kept = Object.keys(
      factsOf('v1aaaaaaaaa', { videoId: 'v1aaaaaaaaa', title: 'A talk', publishedAt: '2026-11-27T10:00:00.000Z', seconds: 1200, privacy: 'public', uploadStatus: 'processed', live: 'none' }, '2026-12-23T10:00:00.000Z'),
    ).filter((column) => !OURS.includes(column))
    expect(sorted(kept)).toEqual(sorted(Object.keys(FACT_SAID)))
    // the page gives no other age for our encrypted backups, so the thirty days are theirs too
    expect(DELETE_AFTER_MS + COPY_LIFE_MS).toBeLessThan(30 * DAY)
    for (const version of VERSIONS) {
      const item = PRIVACY[version].match(VIDEOS_SAID[version])?.[1] ?? ''
      expect(kept.filter((column) => !item.includes(FACT_SAID[column]?.[version] ?? 'no words for it')), version).toEqual([])
      expect(item, version).toContain({ en: 'within 30 days', ar: 'خلال 30 يومًا' }[version])
      const account = PRIVACY[version].match(KEPT_FOR_PUBLISHING[version])?.[1] ?? ''
      expect(account, version).toContain({ en: 'are kept with the run for up to 30 days', ar: 'مع التشغيلة مدة لا تزيد على 30 يومًا' }[version])
    }
  })

  it('says when a channel whose access stopped is read, found and deleted, in the days the code takes', () => {
    const [read, forget] = [IDENTITY_EVERY_MS / DAY, FORGET_AFTER_MS / DAY]
    // the policy writes this one as a word
    expect(forget).toBe(10)
    const days: Record<Version, readonly string[]> = {
      en: ['ten days after we find', `at least every ${read} days`, `within ${read + forget} days`],
      ar: ['بعد عشرة أيام من اكتشافنا', `كل ${read} يومًا`, `خلال ${read + forget} يومًا`],
    }
    for (const version of VERSIONS) {
      const item = PRIVACY[version].match(FALLEN_SAID[version])?.[1] ?? ''
      expect(days[version].filter((words) => !item.includes(words)), version).toEqual([])
    }
  })
})

describe('a run that failed', () => {
  /** What n8n keeps of it once the media service hands no file on through n8n (ADR-241). */
  const SAID: Record<Version, string> = {
    en: 'If a run fails, your engine keeps its record for up to 14 days, with the error and the short texts written for the clips, but not the video, its sound, its transcript or a picture from it.',
    ar: 'إذا فشل تشغيل، يحتفظ محرّكك بسجلّه حتى 14 يومًا، ومعه الخطأ والنصوص القصيرة المكتوبة للمقاطع، دون الفيديو أو صوته أو نصّه أو صورة منه.',
  }
  const ENGINE = path.resolve(process.cwd(), '../runtime/agent/deploy/stacks/engine.yaml')

  it('is said to leave its record on the engine for the days n8n keeps one, which our stack does not change', () => {
    for (const version of VERSIONS) expect(PRIVACY[version], version).toContain(SAID[version])
    expect(readFileSync(ENGINE, 'utf8')).not.toContain('EXECUTIONS_DATA_MAX_AGE')
  })
})

describe('a clip’s draft', () => {
  it('is said to go when it is set aside, and to stay with its publication alone once published, as `settleDraft` leaves it', () => {
    expect(PRIVACY.en).toContain('When you set a draft aside, we delete its words and options. When you publish it, it is kept with that publication.</li>')
    expect(PRIVACY.ar).toContain('وحين تستبعد مسودة نحذف كلماتها وخياراتها. وحين تنشرها تُحفظ مع ذلك المنشور.</li>')
  })
})

describe('the visitor’s country', () => {
  /** Everything that reads it: one page, and the two ends of the way to our own server when that page is drawn there. */
  const READERS = [
    'origin/onward.ts',
    'src/app/(dashboard)/workflows/long-to-shorts/page.tsx',
    'src/lib/origin/forward.ts',
  ]

  it('is read by the one page the privacy policy says uses it, and by nothing that could keep it', () => {
    const app = path.resolve(__dirname, '../../..')
    const readers = ['origin', 'src']
      .flatMap((folder) => readdirSync(path.join(app, folder), { recursive: true, encoding: 'utf8' }).map((file) => path.join(folder, file)))
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .filter((file) => /cf-ipcountry/i.test(readFileSync(path.join(app, file), 'utf8')))
      .map((file) => file.replaceAll('\\', '/'))
    expect(readers.sort()).toEqual(READERS)
    expect(PRIVACY.en).toContain('<strong>Your country:</strong>')
    expect(PRIVACY.ar).toContain('<strong>بلدك:</strong>')
  })
})

describe('the writer', () => {
  it('has everyone who hears a clip named where the privacy policy says what the writer sends, in both languages', () => {
    for (const version of VERSIONS) {
      const said = PRIVACY[version].match(WRITER_SAID[version])?.[1] ?? ''
      expect(said, version).not.toBe('')
      expect(
        HEARERS.flatMap((hearer) => [hearer.company, hearer.service]).filter((brand) => !names(said, brand)),
        version,
      ).toEqual([])
    }
  })

  it('is named where the privacy policy says what leaves an engine, so publishing is no longer called the one way out', () => {
    for (const version of VERSIONS) {
      const leaves = PRIVACY[version].match(LEAVES_SAID[version])?.[1] ?? ''
      expect(leaves, version).not.toBe('')
      expect(
        HEARERS.map((hearer) => hearer.company).filter((brand) => !names(leaves, brand)),
        version,
      ).toEqual([])
    }
    expect(PRIVACY.en).not.toContain('The one exception is a clip you choose to publish')
    expect(PRIVACY.ar).not.toContain('والاستثناء الوحيد مقطع تختار نشره')
  })
})

describe('a kept cover', () => {
  const PICTURE = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])
  /** One clip held for later on every platform at once, with a cover of every kind: what a channel keeps of it is its own. */
  const HELD_WITH_EVERY_COVER: Delivery = {
    runId: '77777777-7777-4777-8777-777777777777',
    when: { mode: 'schedule', at: '2026-12-10T09:00:00.000Z' },
    alone: false,
    facebook: defaultFacebook(),
    instagram: defaultInstagram(),
    youtube: defaultYouTube(),
    tiktok: defaultTikTokOptions(),
    snapchat: defaultSnapchat('en'),
    x: defaultX(),
    pinterest: defaultPinterest(),
    vimeo: defaultVimeo(),
    covers: { main: PICTURE, versions: [PICTURE], pinterest: PICTURE, instagram: PICTURE, youtube: PICTURE },
  }
  const CLIP = { door: { baseUrl: 'https://n8n.shop.example.com', runKey: 'run-key' }, engineRunId: '16', n: 1, reportedBytes: 5, seconds: 30 }

  /** The platforms whose cover waits in our storage: those whose channel hands it to be kept until the platform takes it. */
  const WAITS_FOR = (Object.keys(CHANNELS) as PublishingPlatform[]).filter((platform) => {
    const prepared = CHANNELS[platform].prepare(HELD_WITH_EVERY_COVER, CLIP)
    return typeof prepared !== 'string' && Boolean(prepared.cover)
  })
  /** How the policy names a platform here: a Pin is Pinterest's post, and the sentence names the post. */
  const NAMED_AS: Partial<Record<PublishingPlatform, string>> = { pinterest: 'Pin' }
  const BUILT = (Object.keys(CHANNELS) as PublishingPlatform[]).filter((platform) => PLATFORM_REGISTRY[platform].state === 'built')
  const WAIT_SAID: Record<Version, string> = { en: 'waits in our storage', ar: 'مساحة التخزين لدينا' }

  it('is held in storage for some platform, so the sentence below has something to name', () => {
    expect(WAITS_FOR.length).toBeGreaterThan(0)
  })

  it('names exactly the platforms whose cover waits in our storage, where the writer says how long a cover is kept', () => {
    for (const version of VERSIONS) {
      const writer = PRIVACY[version].match(WRITER_SAID[version])?.[1] ?? ''
      const said = sentencesOf(writer).filter((sentence) => sentence.includes(WAIT_SAID[version]))
      expect(said, version).toHaveLength(1)
      const named = BUILT.filter((platform) => names(said[0] ?? '', NAMED_AS[platform] ?? PLATFORM_REGISTRY[platform].name))
      expect(sorted(named), version).toEqual(sorted(WAITS_FOR))
    }
  })
})

describe('disconnecting an account', () => {
  it("is said to withdraw our access exactly where the platform's sign-in has a revoke, on the privacy and deletion pages", () => {
    const pages = { privacy: PRIVACY, 'data-deletion': DELETION }
    for (const [page, prose] of Object.entries(pages)) {
      for (const version of VERSIONS) {
        const said = sentencesOf(prose[version]).filter((sentence) => sentence.includes(WITHDRAW_SAID[version]))
        expect(said, `${page} ${version}`).toHaveLength(1)
        const named = PUBLISHED_TO.filter((brand) => names(said[0] ?? '', brand))
        expect(sorted(named), `${page} ${version}`).toEqual(sorted(WITHDRAWN))
      }
    }
  })
})

describe("what the code reads and deletes of a person's channel, said in full (PRD-70)", () => {
  /** Each statement by what the code does: where it stands, and its words in both languages. */
  const SAID: readonly { readonly does: string; readonly on: Prose; readonly words: Prose }[] = [
    {
      does: 'asks YouTube again at every start whose the video is, and reads the window’s lists and sets a cover',
      on: PRIVACY,
      words: {
        en: 'to confirm each time you start a run that the video is on your channel, to show them to you, and, when you chose the channel as an automation\'s source, to find the new ones; and, when you publish, to read YouTube\'s categories and languages and to set the cover you chose.',
        ar: 'ولنتأكد في كل مرة تبدأ فيها تشغيلًا أن الفيديو على قناتك، ولنعرضها لك، ولمعرفة الجديد منها حين تختار القناة مصدرًا لأتمتة؛ وعند النشر لقراءة تصنيفات YouTube ولغاته ووضع الغلاف الذي اخترته.',
      },
    },
    {
      does: 'asks YouTube whose video a pasted link names, and keeps nothing of one that is not theirs (`linked-video.test.ts`)',
      on: PRIVACY,
      words: {
        en: 'We do not read your followers or your messages. When you paste a video\'s link, we ask YouTube whose it is and whether we can make clips from it, and we keep nothing about a video that is not yours.',
        ar: 'لا نقرأ متابعيك ولا رسائلك. وعندما تلصق رابط فيديو، نسأل YouTube لمن هو وهل يمكن أن نصنع منه مقاطع، ولا نحتفظ بشيء عن فيديو ليس لك.',
      },
    },
    {
      does: 'hands a video’s public picture on and keeps none of it',
      on: PRIVACY,
      words: {
        en: 'To show you a video\'s picture, our server reads its public thumbnail from YouTube and does not store it.',
        ar: 'ولنعرض لك صورة الفيديو يقرأ خادمنا صورته المصغّرة العامة من YouTube ولا يخزّنها.',
      },
    },
    {
      does: 'keeps the video’s id with its run',
      on: PRIVACY,
      words: { en: 'we also keep the video\'s id, what you asked of it', ar: 'نحفظ أيضًا رقم الفيديو، وما طلبته فيه' },
    },
    {
      does: 'deletes an account’s row, and all that hangs from a channel, at Disconnect (section 5)',
      on: PRIVACY,
      words: {
        en: 'deletes at once the account\'s tokens, its name and the address of its picture, and the record of what was published to it, and for a YouTube channel also the list of its videos and the automation that takes them;',
        ar: 'يحذف فورًا رموز الحساب واسمه وعنوان صورته وسجلّ ما نُشر عليه، ومعها في قناة YouTube قائمة فيديوهاتها والأتمتة التي تأخذ منها،',
      },
    },
    {
      does: 'deletes the same as soon as an account is disconnected (section 7)',
      on: PRIVACY,
      words: {
        en: 'for a YouTube channel, together with the list of its videos and the automation that takes them).',
        ar: 'وفي قناة YouTube تُحذف معها قائمة فيديوهاتها والأتمتة التي تأخذ منها).',
      },
    },
    {
      does: 'deletes the same, on the page that says how to delete',
      on: DELETION,
      words: {
        en: 'the account\'s name and the address of its picture, and for a YouTube channel the list of its videos and the automation that takes them.',
        ar: 'اسم الحساب وعنوان صورته، وفي قناة YouTube قائمة فيديوهاتها والأتمتة التي تأخذ منها.',
      },
    },
  ]

  it.each(SAID)('$does', ({ on, words }) => {
    for (const version of VERSIONS) expect(on[version], version).toContain(words[version])
  })
})

describe("Google's own copy of a channel's videos", () => {
  /** The privacy policy's item on the consent to have Google hand the videos over (ADR-215). */
  const COPY_SAID: Record<Version, RegExp> = {
    en: /<li><strong>Your videos from Google:<\/strong>([\s\S]*?)<\/li>/,
    ar: /<li><strong>فيديوهاتك من Google:<\/strong>([\s\S]*?)<\/li>/,
  }
  /** What the code does with it: whose copy, which videos, where they go, how long, how the grant is kept and ended. */
  const FACTS: Record<Version, readonly string[]> = {
    en: ['all the public videos', 'only the videos you pick', 'to your own server', 'deleted from your server when its run ends', 'encrypted', 'delete it and end it at Google'],
    ar: ['كل الفيديوهات العامة', 'الفيديوهات التي تختارها', 'إلى خادمك أنت', 'يُحذف الملف من خادمك عند انتهاء تشغيله', 'مشفّرًا', 'فنحذفه وننهيه عند Google'],
  }

  it('is described once in each language, for the one scope the consent asks for', () => {
    const asked = new URL(portabilityConsentUrl({ clientId: 'id', redirectUri: 'https://dashboard.example.com/cb', state: 's', challenge: 'c' })).searchParams.get('scope')
    expect(asked).toBe('https://www.googleapis.com/auth/dataportability.youtube.public_videos')
    for (const version of VERSIONS) {
      const said = PRIVACY[version].match(COPY_SAID[version])?.[1] ?? ''
      expect(FACTS[version].filter((fact) => !said.includes(fact)), version).toEqual([])
    }
  })
})

describe('the terms', () => {
  it("bind publishing to YouTube to YouTube's Terms of Service, in both languages", () => {
    for (const version of VERSIONS) {
      expect(TERMS[version], version).toContain('YouTube API Services')
      expect(TERMS[version], version).toContain(`href="${YOUTUBE_TERMS}"`)
    }
    expect(TERMS.en).toContain('you agree to be bound by')
    expect(TERMS.ar).toContain('توافق على الالتزام')
  })

  it('end their acceptable use with where a notice of infringement goes and what we do with it, in both languages', () => {
    /** The last paragraph of section 6: what stands right before the heading of section 7. */
    const LAST_OF_SECTION_6 = /<p>((?:(?!<\/?p>)[\s\S])*)<\/p>\s*<h2>7\./
    const NOTICE: Prose = {
      en: "If you believe that content stored or processed on our infrastructure infringes your copyright or other rights, write to Support@UwUMat9.com and say what the content is and where it appears. We review every formal notice, and remove or stop what is within our control. What is published on YouTube or another platform is handled under that platform's own terms and procedures.",
      ar: 'إذا رأيت أن محتوى مخزَّنًا أو معالَجًا على بنيتنا ينتهك حقوق النشر أو حقوقًا أخرى لك، فراسلنا على Support@UwUMat9.com واذكر المحتوى ومكان ظهوره. نراجع كل إخطار رسمي، ونزيل ما يقع ضمن سيطرتنا أو نوقفه. أما ما نُشر على YouTube أو منصة أخرى فتسري عليه شروط تلك المنصة وإجراءاتها.',
    }
    for (const version of VERSIONS) {
      const said = TERMS[version].match(LAST_OF_SECTION_6)?.[1] ?? ''
      expect(said.replace(/<[^>]+>/g, ''), version).toBe(NOTICE[version])
      expect(said, version).toContain('href="mailto:Support@UwUMat9.com"')
    }
  })
})

describe('the cookie policy', () => {
  /** Every cookie our code sets, by the name it sets it under. */
  const SET_BY_US = [LOCALE_COOKIE, SESSION_COOKIE_NAME, ORG_COOKIE, META_STATE_COOKIE, META_PICK_COOKIE, GOOGLE_SIGN_IN_COOKIE, ...Object.values(SIGN_IN_COOKIE)]

  /** A row's name as patterns: " · " parts two cookies in one row, and "…" stands for the part that varies. */
  const patternsOf = (name: string): RegExp[] =>
    name.split(' · ').map((one) => new RegExp(`^${one.split('…').map(escaped).join('[a-z0-9_-]+')}$`))

  it('lists every cookie the code sets', () => {
    const listed = COOKIE_ROWS.flatMap((row) => patternsOf(row.name))
    expect(SET_BY_US.filter((name) => !listed.some((pattern) => pattern.test(name)))).toEqual([])
  })
})
