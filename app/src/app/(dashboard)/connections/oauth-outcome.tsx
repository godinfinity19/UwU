'use client'

import { useRouter } from 'next/navigation'
import { CheckCircle2, X } from 'lucide-react'

import { PLATFORM_REGISTRY } from '@/lib/platforms/registry'
import type { PlatformId } from '@/lib/platforms/types'

/**
 * What the OAuth round-trip actually said.
 *
 * ## The bug this exists to end
 *
 * Both OAuth routes already answer honestly: the start route bounces to
 * `/connections?oauth_error=<platform>&reason=app_credentials_missing`, and the
 * callback adds `denied`, `state_mismatch`, `pkce_missing` or `exchange_failed`.
 * **Nothing on this page has ever read those parameters.**
 *
 * So a refused sign-in re-rendered the page byte-for-byte unchanged, and from the
 * owner's side the button "did nothing" — the single most expensive UI failure in
 * this project, because it makes a working system indistinguishable from a broken
 * one and sends you looking in the wrong place. The server was never silent; the
 * screen was.
 *
 * Success is announced for the same reason: a connection that completes and says
 * nothing is a page you have to re-read to trust.
 */

const REASONS: Record<string, string> = {
  app_credentials_missing:
    'لم يبدأ تسجيل الدخول أصلًا — بيانات التطبيق ناقصة في الخزنة. افتح بطاقة المنصة ثم «إعدادات المطوّر (مرة واحدة)» وأدخل المعرّف والسرّ معًا؛ أحدهما وحده لا يكفي.',
  unknown_platform: 'منصة غير معروفة — الرابط غير صحيح.',
  denied: 'أُلغي الإذن من شاشة المنصة. لم يتغيّر شيء، ويمكنك المحاولة مرة أخرى.',
  state_mismatch:
    'انتهت مهلة التحقق (١٠ دقائق) أو اكتملت العملية في نافذة أخرى. ابدأ من جديد من نفس التبويب.',
  pkce_missing: 'فُقد مفتاح التحقق أثناء التنقّل. ابدأ تسجيل الدخول من جديد.',
  exchange_failed:
    'المنصة رفضت إتمام التبادل. الغالب أن رابط العودة غير مسجّل حرفيًا في لوحة التطبيق — لا بد أن يكون بالضبط https://dashboard.uwumat9.com/auth/<المنصة>/callback',
}

const FALLBACK = 'تعذّر إتمام تسجيل الدخول. حاول مرة أخرى.'

function labelOf(id: string): string {
  return PLATFORM_REGISTRY[id as PlatformId]?.labelAr ?? id
}

export function OAuthOutcome({
  ok,
  error,
  reason,
}: {
  ok: string | null
  error: string | null
  reason: string | null
}): JSX.Element | null {
  const router = useRouter()
  if (!ok && !error) return null

  /* Strip the parameters so a reload does not re-announce a finished event —
     `replace` rather than `push` so Back does not walk into the banner again. */
  const dismiss = () => router.replace('/connections')

  const success = Boolean(ok)
  const platform = ok ?? error ?? ''

  return (
    <div
      role="status"
      className={
        success
          ? 'mb-5 flex items-start gap-3 rounded-card border border-success/40 bg-card2/60 px-4 py-3.5'
          : 'mb-5 flex items-start gap-3 rounded-card border border-danger/40 bg-card2/60 px-4 py-3.5'
      }
    >
      {success ? (
        <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" aria-hidden />
      ) : (
        <span
          aria-hidden
          className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-danger-fill ring-2 ring-danger-fill/25"
        />
      )}

      <div className="min-w-0 flex-1">
        <p className={success ? 'text-sm font-medium text-success' : 'text-sm font-medium text-danger'}>
          {success
            ? `تم ربط ${labelOf(platform)} ✅`
            : `لم يكتمل ربط ${labelOf(platform)}`}
        </p>
        {!success && (
          <p className="mt-1 text-sm leading-relaxed text-muted-strong">
            {(reason && REASONS[reason]) || FALLBACK}
          </p>
        )}
      </div>

      <button
        type="button"
        onClick={dismiss}
        aria-label="إخفاء"
        className="hover-lift -m-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted hover:text-fg"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}
