import { isAtHome, type DatabasePhase } from '@/lib/database/phase'
import type { ApiHome } from '@/lib/origin/home'

/**
 * What the policy says of the house a workspace's data lives in.
 *
 * The words follow the database the product runs on while the page is drawn, so they change with the move: a visitor
 * never reads of it before it happened, nor of the old house after it. While the data is being copied it is still in
 * the old one. That the dashboard runs on our server too is said while requests are sent there, and no longer once they
 * are taken back. The owner read and approved both on 2026-12-25. The hosted words go when the last copy left there is
 * deleted.
 */
export interface DataHomeWords {
  /** Whoever holds the data for us: the end of the sentence that begins section 8, HTML. */
  readonly providers: string
  /** Items of section 7 that are true of this house alone, HTML; empty when there are none. */
  readonly retention: string
}

type Languages = { readonly en: DataHomeWords; readonly ar: DataHomeWords }

const HOSTED: Languages = {
  en: {
    providers:
      '<strong>Supabase</strong> (database and authentication) and <strong>Cloudflare</strong> (hosting, network, and Workers AI transcription).',
    retention: '',
  },
  ar: {
    providers:
      '<strong>Supabase</strong> (قاعدة البيانات والمصادقة) و<strong>Cloudflare</strong> (الاستضافة والشبكة، والتفريغ الصوتي عبر Workers AI).',
    retention: '',
  },
}

/** What our own server runs, by where requests are sent: the data alone, or the dashboard with it. */
const ON_OUR_SERVER: Record<ApiHome['at'], { readonly en: string; readonly ar: string }> = {
  worker: { en: 'database and sign-in', ar: 'قاعدة بياناتنا وتسجيل الدخول' },
  ovh: { en: 'database, sign-in and dashboard', ar: 'قاعدة بياناتنا وتسجيل الدخول ولوحة التحكم' },
}

const own = (apiAt: ApiHome['at']): Languages => ({
  en: {
    providers: `<strong>OVHcloud</strong> (the servers in Germany that run our ${ON_OUR_SERVER[apiAt].en}), <strong>Cloudflare</strong> (hosting, network, Workers AI transcription, and encrypted backups of our database) and <strong>Zoho</strong> (the mailbox that sends our sign-in emails). Until December 2026 our database and sign-in ran on <strong>Supabase</strong>; we delete the last copy left there within 7 days of the move.`,
    retention: `
  <li>We keep encrypted backups of our database for up to 5 days, only to recover from a failure. What you delete is gone from them within that time.</li>`,
  },
  ar: {
    providers: `<strong>OVHcloud</strong> (الخوادم التي تعمل عليها ${ON_OUR_SERVER[apiAt].ar}، في ألمانيا)، و<strong>Cloudflare</strong> (الاستضافة والشبكة، والتفريغ الصوتي عبر Workers AI، ونسخ احتياطية مشفّرة من قاعدة بياناتنا)، و<strong>Zoho</strong> (البريد الذي يرسل رسائل تسجيل الدخول). وحتى ديسمبر 2026 كانت قاعدة البيانات وتسجيل الدخول على <strong>Supabase</strong>، ونحذف آخر نسخة باقية هناك خلال 7 أيام من النقل.`,
    retention: `
  <li>نحتفظ بنسخ احتياطية مشفّرة من قاعدة بياناتنا لمدة أقصاها 5 أيام، للتعافي من الأعطال فقط. وما تحذفه يختفي منها خلال هذه المدة.</li>`,
  },
})

/** The words for the house the data is in while the product runs in this phase, with requests sent to this home. */
export const dataHomeWords = (phase: DatabasePhase, apiAt: ApiHome['at']): Languages => (isAtHome(phase) ? own(apiAt) : HOSTED)
