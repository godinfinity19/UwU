import type { ReactElement, ReactNode } from 'react'
import { cairoDate, cairoDayKey, cairoTime } from '@/lib/time/zones'

/**
 * Arabic/RTL formatting for the activity centre. Kept pure and in one place so
 * the wording (and the bidi handling around numerals) is decided once.
 */

/**
 * Numerals render as an isolated LTR run inside the RTL shell, with tabular
 * figures so a value that ticks every poll never reflows the row around it.
 */
export function Num({ children }: { children: ReactNode }): ReactElement {
  return <span className="ltr tnum">{children}</span>
}

/** `m:ss`, or `h:mm:ss` once a run passes the hour — always fully numeric. */
export function hms(totalSec: number): string {
  const s = Number.isFinite(totalSec) ? Math.max(0, Math.floor(totalSec)) : 0
  const pad = (n: number): string => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`
}

export function durText(sec: number | null): string {
  return sec == null ? '—' : hms(sec)
}

/**
 * The explicit "كام في المية" the owner asked for. The Arabic percent sign sits
 * INSIDE the LTR run with the digits: as a bidi-neutral character it would
 * otherwise flip to the wrong side of the number in the RTL paragraph.
 */
export function pctText(progress: number): string {
  const n = Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : 0
  return `${Math.round(n * 100)}٪`
}

/**
 * The remaining-time estimate, split so the caller can wrap the numeral in
 * `.ltr`/`.tnum` while the Arabic unit stays in the RTL run. Arabic is
 * dual-sensitive (1 دقيقة / 2 دقيقتين / 3–10 دقايق / 11+ دقيقة), so the small
 * counts carry no numeral at all — that is how the language actually reads.
 */
export type EtaParts = { num: string | null; text: string }

export function etaParts(sec: number | null): EtaParts {
  if (sec == null || !Number.isFinite(sec)) return { num: null, text: '—' }
  if (sec < 60) return { num: null, text: 'أقل من دقيقة' }

  const minutes = Math.round(sec / 60)
  if (minutes < 90) {
    if (minutes === 1) return { num: null, text: 'حوالي دقيقة' }
    if (minutes === 2) return { num: null, text: 'حوالي دقيقتين' }
    return { num: String(minutes), text: minutes <= 10 ? 'دقايق' : 'دقيقة' }
  }

  const hours = Math.round(minutes / 60)
  if (hours === 2) return { num: null, text: 'حوالي ساعتين' }
  return { num: String(hours), text: hours <= 10 ? 'ساعات' : 'ساعة' }
}

/**
 * Every event time renders in Cairo time (the product's home zone) rather than
 * the viewer's, so timestamps mean the same thing wherever the dashboard opens.
 *
 * A bare clock is only honest for today. n8n's feed reaches back days, so an
 * older run showed "01:09:32" and read as an hour ago — the owner saw five-day-old
 * runs and took them for live activity. Anything not from today carries its date.
 */
export function clockText(iso: string | null): string {
  if (!iso) return '—'
  const time = cairoTime(iso)
  if (time === '—') return '—'
  const isToday = cairoDayKey(iso) === cairoDayKey(new Date())
  return isToday ? time : `${cairoDate(iso)} · ${time}`
}
