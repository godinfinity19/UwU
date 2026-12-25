import { isAtHome, type DatabasePhase } from '@/lib/database/phase'

/**
 * What the policy says of the house a workspace's data lives in.
 *
 * The words follow the database the product runs on while the page is drawn, so they change with the move: a visitor
 * never reads of it before it happened, nor of the old house after it. While the data is being copied it is still in
 * the old one. The owner read and approved the new words on 2026-12-25; that the dashboard too runs on our server is
 * said only once it does. The hosted words go when the last copy left there is deleted.
 */
export interface DataHomeWords {
  /** The day the policy last changed, as its first line says it. */
  readonly updated: string
  /** Whoever holds the data for us: the end of the sentence that begins section 8, HTML. */
  readonly providers: string
  /** Items of section 7 that are true of this house alone, HTML; empty when there are none. */
  readonly retention: string
}

type Languages = { readonly en: DataHomeWords; readonly ar: DataHomeWords }

const HOSTED: Languages = {
  en: {
    updated: 'December 24, 2026',
    providers:
      '<strong>Supabase</strong> (database and authentication) and <strong>Cloudflare</strong> (hosting, network, and Workers AI transcription).',
    retention: '',
  },
  ar: {
    updated: '24 ديسمبر 2026',
    providers:
      '<strong>Supabase</strong> (قاعدة البيانات والمصادقة) و<strong>Cloudflare</strong> (الاستضافة والشبكة، والتفريغ الصوتي عبر Workers AI).',
    retention: '',
  },
}

const OWN: Languages = {
  en: {
    updated: 'December 25, 2026',
    providers:
      '<strong>OVHcloud</strong> (the servers in Germany that run our database and sign-in), <strong>Cloudflare</strong> (hosting, network, Workers AI transcription, and encrypted backups of our database) and <strong>Zoho</strong> (the mailbox that sends our sign-in emails). Until December 2026 our database and sign-in ran on <strong>Supabase</strong>; we delete the last copy left there within 7 days of the move.',
    retention: `
  <li>We keep encrypted backups of our database for up to 5 days, only to recover from a failure. What you delete is gone from them within that time.</li>`,
  },
  ar: {
    updated: '25 ديسمبر 2026',
    providers:
      '<strong>OVHcloud</strong> (الخوادم التي تعمل عليها قاعدة بياناتنا وتسجيل الدخول، في ألمانيا)، و<strong>Cloudflare</strong> (الاستضافة والشبكة، والتفريغ الصوتي عبر Workers AI، ونسخ احتياطية مشفّرة من قاعدة بياناتنا)، و<strong>Zoho</strong> (البريد الذي يرسل رسائل تسجيل الدخول). وحتى ديسمبر 2026 كانت قاعدة البيانات وتسجيل الدخول على <strong>Supabase</strong>، ونحذف آخر نسخة باقية هناك خلال 7 أيام من النقل.',
    retention: `
  <li>نحتفظ بنسخ احتياطية مشفّرة من قاعدة بياناتنا لمدة أقصاها 5 أيام، للتعافي من الأعطال فقط. وما تحذفه يختفي منها خلال هذه المدة.</li>`,
  },
}

/** The words for the house the data is in while the product runs in this phase. */
export const dataHomeWords = (phase: DatabasePhase): Languages => (isAtHome(phase) ? OWN : HOSTED)
