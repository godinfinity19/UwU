/**
 * Time zones the product displays — Egypt is the home zone (all dashboard
 * timestamps render in Cairo time), plus the MENA zones the owner tracks.
 * One registry, IANA zone names (DST-correct forever), no hardcoded offsets.
 */
export type ZoneInfo = {
  id: string // IANA zone
  labelAr: string
  flag: string
  isHome?: boolean
}

export const HOME_ZONE = 'Africa/Cairo'

export const ZONES: readonly ZoneInfo[] = [
  { id: 'Africa/Cairo', labelAr: 'مصر', flag: '🇪🇬', isHome: true },
  { id: 'Asia/Riyadh', labelAr: 'السعودية', flag: '🇸🇦' },
  { id: 'Asia/Dubai', labelAr: 'الإمارات', flag: '🇦🇪' },
  { id: 'Asia/Kuwait', labelAr: 'الكويت', flag: '🇰🇼' },
  { id: 'Asia/Bahrain', labelAr: 'البحرين', flag: '🇧🇭' },
  { id: 'Asia/Beirut', labelAr: 'لبنان', flag: '🇱🇧' },
  { id: 'Africa/Casablanca', labelAr: 'المغرب', flag: '🇲🇦' },
] as const

/** HH:MM:SS in a zone (24h, LTR-safe digits). */
export function timeInZone(zone: string, date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: zone,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date)
}

/** HH:MM:SS in Cairo — the canonical display time for all dashboard events. */
export function cairoTime(date: Date | number | string): string {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date
  if (Number.isNaN(d.getTime())) return '—'
  return timeInZone(HOME_ZONE, d)
}

/** The Cairo calendar day of an instant, as `YYYY-MM-DD` — for same-day comparisons. */
export function cairoDayKey(date: Date | number | string): string {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date
  if (Number.isNaN(d.getTime())) return ''
  return new Intl.DateTimeFormat('en-CA', { timeZone: HOME_ZONE }).format(d)
}

/** `12 يوليو` in Cairo — the date half of an event stamp, no year. */
export function cairoDate(date: Date | number | string): string {
  const d = typeof date === 'string' || typeof date === 'number' ? new Date(date) : date
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('ar-EG', { timeZone: HOME_ZONE, day: 'numeric', month: 'long' }).format(d)
}

/** Current UTC offset of a zone, e.g. "+02:00" (DST-aware, computed not hardcoded). */
export function zoneOffset(zone: string, date = new Date()): string {
  const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'longOffset' })
    .formatToParts(date)
    .find((p) => p.type === 'timeZoneName')?.value
  // "GMT+02:00" → "+02:00"; plain "GMT" → "+00:00"
  const m = part?.match(/GMT([+-]\d{2}:\d{2})?/)
  return m ? (m[1] ?? '+00:00') : ''
}
