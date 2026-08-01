'use client'

import type { ReactNode } from 'react'

import { cn } from '@/lib/cn'
import { since } from '@/lib/format'
import { PLATFORM_ORDER } from '@/lib/platforms/registry'
import type { ConnectionState, PlatformId, PlatformStatus } from '@/lib/platforms/types'
import { useLabels, usePrefs } from '@/lib/prefs'
import { platformBg } from '@/lib/series'
import { useStudio } from '@/lib/studio/provider'
import type { Renewal } from '@/lib/types'
import type { N8nConnection } from '@/types/db'
import { RevealBlock } from '@/components/motion/Reveal'
import { PlatformGrid } from '@/components/platforms/platform-grid'
import { PageHeader } from '@/components/shell/PageHeader'
import { CapabilityNote } from '@/components/ui/Capability'
import { Card, CardHead } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { StatusPill, type Tone } from '@/components/ui/Pill'
import { N8nConnectForm } from './n8n-connect-form'
import { OAuthOutcome } from './oauth-outcome'

/**
 * Connections — the page with the most real wiring in the product.
 *
 * The registry model (ADR-027): app credentials are entered once, then every
 * link is one click, and one callback route serves all the platforms. Adding a
 * platform is a **registration**, not a change — which is why the tiles, the
 * fields and the renewal rows are all generated from registries rather than
 * written out.
 *
 * ── two sources, on purpose ─────────────────────────────────────────────────
 * `statuses` (the encrypted vault, read per request) is the ONLY authority on
 * "is this platform connected": the OAuth callback stores its token there, and
 * that is what the sign-in / manual-key surface acts on. `view.connections`
 * comes from the `platform_accounts` table, which nothing writes yet — so its
 * `connected`/`blocked` counts are not used anywhere on this page. What it *is*
 * authoritative about is used: `renewal` (the token kind, from the OAuth docs)
 * and `needsAppConfig` (also vault-derived, via `readAppConfigured`).
 *
 * Quoting two different "connected" numbers on one screen is how a dashboard
 * loses the reader's trust, so there is exactly one.
 */
export function ConnectionsView({
  n8n,
  statuses,
  outcome,
}: {
  n8n: N8nConnection | null
  statuses: PlatformStatus[]
  /** What the OAuth round-trip reported, straight from the query string. */
  outcome: { ok: string | null; error: string | null; reason: string | null }
}) {
  const { view } = useStudio()
  const { locale } = usePrefs()

  /* Same fallback the grid uses, so the counts here and the tiles below can
     never disagree about a platform that has no vault row at all. */
  const stateById = new Map<PlatformId, ConnectionState>(
    PLATFORM_ORDER.map((id) => [id, statuses.find((s) => s.id === id)?.state ?? 'disconnected']),
  )
  const connectedCount = PLATFORM_ORDER.filter((id) => stateById.get(id) === 'connected').length
  const openCount = PLATFORM_ORDER.length - connectedCount
  const missingAppConfig = view.connections.needsAppConfig.length
  const automation = view.automation

  return (
    <>
      <PageHeader
        title="الاتصال والحسابات"
        lede="n8n وحسابات المنصات. كل المفاتيح تُخزَّن مشفّرة في الخزنة ولا تعود إلى المتصفح مرة أخرى."
      />

      {/*
        The OAuth outcome banner lives in `platform-grid.tsx` (`useOAuthToast`),
        which has read these parameters all along — I added a SECOND reader here
        and shipped two banners for one event. Removed rather than kept: the
        grid's sits with the tiles it refers to, and it also refreshes the
        statuses on success, which a banner above the fold cannot.
      */}
      <RevealBlock>
        <dl className="grid grid-cols-2 gap-4 rounded-card border border-ink-150 bg-white p-5 sm:grid-cols-4">
          <Stat
            k="منصات موصولة"
            v={connectedCount}
            d={`من ${PLATFORM_ORDER.length} منصات مسجّلة`}
            tone={connectedCount > 0 ? 'ok' : 'warn'}
          />
          <Stat
            k="بانتظار الربط"
            v={openCount}
            d={openCount > 0 ? 'النشر يتخطّاها' : 'كلها موصولة'}
            tone={openCount > 0 ? 'warn' : 'ok'}
          />
          <Stat
            k="بيانات تطبيق ناقصة"
            v={missingAppConfig}
            d="تحتاج إدخالًا مرة واحدة"
            tone={missingAppConfig > 0 ? 'warn' : undefined}
          />
          <Stat
            k="n8n"
            v={automation.online ? 'يعمل' : 'متوقف'}
            d={automation.lastPulse ? `آخر نبضة ${since(automation.lastPulse, locale)}` : 'لا نبضة بعد'}
            tone={automation.online ? 'ok' : 'bad'}
          />
        </dl>
      </RevealBlock>

      {/* n8n first — nothing downstream works without it */}
      <RevealBlock delay={0.04}>
        <Card>
          <CardHead title="n8n" sub="workflow واحد موحّد" />
          <div className="grid gap-6 lg:grid-cols-2">
            <N8nConnectForm connection={n8n} />

            <div className="flex flex-col gap-4">
              <dl>
                <KV
                  k="الحالة"
                  v={
                    <StatusPill tone={automation.online ? 'ok' : 'bad'}>
                      {automation.online ? 'متصل' : 'مفصول'}
                    </StatusPill>
                  }
                />
                <KV k="الـworkflow" v={view.data.n8n.workflowInstalled ? 'مثبّت' : 'غير مثبّت'} />
                <KV k="آخر نبضة" v={automation.lastPulse ? since(automation.lastPulse, locale) : '—'} />
                <KV k="تشغيلات فشلت (٢٤ ساعة)" v={automation.failedRuns} mono />
                <KV k="المداخل" v={<span className="ltr">clip-job · latest · publish</span>} mono />
              </dl>

              <p className="flex items-start gap-2 rounded-in border border-info-line bg-info-wash/60 px-3 py-2 text-xs leading-relaxed text-info-ink">
                <Icon name="lock" size={13} className="mt-[2px] shrink-0" />
                <span>
                  الجدولة تعيش في لوحة التحكم لا في n8n، لأن إطلاق منشور يحتاج توكن مفكوكًا — وn8n لا
                  يستطيع فك الخزنة. n8n يدق الجرس فقط، ولوحة التحكم هي التي تعمل. النتيجة: آلية جدولة
                  واحدة موحّدة لكل المنصات.
                </span>
              </p>
            </div>
          </div>
        </Card>
      </RevealBlock>

      {/* the renewal kinds, before the tiles — the distinction people miss */}
      <RevealBlock delay={0.08}>
        <Card>
          <CardHead title="تجديد التوكن" sub="ثلاثة أنواع، ثلاث طرق للفشل" />
          <TokenRenewal stateById={stateById} />
        </Card>
      </RevealBlock>

      {/* ── the platform containers ──────────────────────────────────────────
          Deliberately NOT gated on `stateOf('platforms')`. That section reports
          `empty` when nothing is connected yet — which is the exact moment this
          grid is the most useful thing on the screen. Each tile carries its own
          state instead. */}
      <div className="flex flex-col gap-5">
        <RevealBlock delay={0.12}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sub font-semibold">حسابات المنصات</h2>
              <p className="mt-2 max-w-prose text-body leading-relaxed text-ink-500">
                كل منصة لها حاوية بحالتها اللحظية — اضغط على أي منصة لتسجيل الدخول أو للربط اليدوي
                بالمفاتيح (حسب وثائق المنصة الرسمية)، ولعرض التحليلات وأفضل أوقات النشر.
              </p>
            </div>
            <StatusPill tone={connectedCount > 0 ? 'ok' : 'muted'} className="mb-1">
              <span className="ltr">
                {connectedCount}/{PLATFORM_ORDER.length}
              </span>
              متصلة
            </StatusPill>
          </div>
        </RevealBlock>

        {/* Outside any motion wrapper on purpose: the grid mounts a
            `position: fixed` slide-over, and an animated ancestor's transform
            would become its containing block and pin it to this section. */}
        <PlatformGrid initialStatuses={statuses} />
      </div>

      <RevealBlock delay={0.16}>
        <Card>
          <CardHead title="الفصل" />
          <CapabilityNote id="connections.disconnect" />
          <p className="mt-3 max-w-prose text-xs leading-relaxed text-ink-500">
            فيسبوك وحده هو الذي يمسح صف التوكن المشفّر فعلًا. الباقي يزيل بيانات التطبيق ويترك التوكن —
            أي أن الحاوية تقول «غير متصل» والدخول ما يزال يعمل. هذا البند في أول قائمة الإصلاحات.
          </p>
        </Card>
      </RevealBlock>
    </>
  )
}

/* ── the readouts ─────────────────────────────────────────────────────────── */

function Stat({
  k,
  v,
  d,
  tone,
}: {
  k: string
  v: ReactNode
  d?: ReactNode
  tone?: 'ok' | 'warn' | 'bad'
}) {
  return (
    <div className="min-w-0">
      <dt className="eyebrow">{k}</dt>
      <dd>
        <p
          className={cn(
            'mt-2 truncate text-stat font-bold tabular-nums',
            tone === 'ok'
              ? 'text-success-ink'
              : tone === 'warn'
                ? 'text-warning-ink'
                : tone === 'bad'
                  ? 'text-critical-ink'
                  : 'text-ink-900',
          )}
        >
          {v}
        </p>
        {d ? <p className="mt-1 truncate text-xs text-ink-500">{d}</p> : null}
      </dd>
    </div>
  )
}

function KV({ k, v, mono = false }: { k: string; v: ReactNode; mono?: boolean }) {
  return (
    <div className="rule-dotted flex items-baseline justify-between gap-4 py-[7px]">
      <dt className="shrink-0 text-xs text-ink-500">{k}</dt>
      <dd className={cn('min-w-0 truncate text-xs font-medium text-ink-900', mono && 'font-mono tabular-nums')}>
        {v}
      </dd>
    </div>
  )
}

/* ── token renewal, as a kind ─────────────────────────────────────────────── */

const RENEWAL_COPY: Record<Renewal, { label: string; detail: string; tone: Tone }> = {
  fixed: {
    label: 'تجديد تلقائي ثابت',
    detail: 'توكن التحديث نفسه يُستخدم كل مرة — إذا عمل مرة فسيعمل دائمًا.',
    tone: 'ok',
  },
  rotating: {
    label: 'تجديد تلقائي دوّار',
    detail: 'التوكن يتبدّل مع كل تجديد. إذا ضاع تجديد واحد في المنتصف، تنكسر السلسلة ويلزم ربط جديد.',
    tone: 'warn',
  },
  'manual-only': {
    label: 'لا تجديد',
    detail: 'هذه المنصة لا تمنح توكن تحديث أصلًا. ينتهي التوكن في موعده ويلزم تسجيل الدخول يدويًا.',
    tone: 'bad',
  },
}

/**
 * Three renewal kinds that fail in three different ways.
 *
 * Flattening them into "expires in N days" is the mistake this panel exists to
 * prevent: four hours on a self-renewing token is routine, and forty days on
 * Meta's is a deadline. Same number, opposite meaning. So the *kind* is the
 * primary thing on the row and the countdown is secondary to it.
 *
 * The connected reading comes from the vault (`stateById`), not from the
 * snapshot, so it agrees with the tiles below. The countdown comes from the
 * snapshot — and when it is absent the row says the deadline is not recorded
 * rather than claiming the token never expires, which would be a flat lie on
 * the two Meta platforms.
 */
function TokenRenewal({ stateById }: { stateById: Map<PlatformId, ConnectionState> }) {
  const { view } = useStudio()
  const L = useLabels()

  return (
    <ul className="flex flex-col gap-2">
      {view.connections.health.map((h) => {
        const copy = RENEWAL_COPY[h.connection.renewal]
        const linked = stateById.get(h.connection.platform) === 'connected'
        const days = h.hoursLeft === null ? null : Math.round(h.hoursLeft / 24)
        const urgent = linked && h.urgent

        return (
          <li
            key={h.connection.platform}
            className={cn(
              'flex flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-center sm:gap-4',
              urgent ? 'border-warning-line bg-warning-wash/50' : 'border-ink-150 bg-white',
            )}
          >
            <span className="flex shrink-0 items-center gap-2 sm:w-[104px]">
              <span
                aria-hidden
                className={cn(
                  'h-[9px] w-[9px] shrink-0 rounded-full',
                  platformBg(h.connection.platform),
                  !linked && 'opacity-35',
                )}
              />
              <span className="truncate text-body font-medium text-ink-900">
                {L.platform(h.connection.platform)}
              </span>
            </span>

            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill tone={linked ? copy.tone : 'muted'} icon={h.willAutoRenew ? 'refresh' : 'lock'}>
                  {copy.label}
                </StatusPill>
                {linked ? null : <StatusPill tone="muted">غير متصل</StatusPill>}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-ink-500">{copy.detail}</p>
            </div>

            <div className="shrink-0 text-end">
              {!linked ? (
                <span className="font-mono text-mono-lg text-ink-400">—</span>
              ) : h.hoursLeft === null ? (
                <>
                  <p className="font-mono text-mono-lg text-ink-400">—</p>
                  <p className="eyebrow mt-[2px]">المهلة غير مسجّلة</p>
                </>
              ) : h.hoursLeft <= 0 ? (
                <span className="font-mono text-mono-lg font-semibold text-critical-ink">انتهت بالفعل</span>
              ) : (
                <>
                  <p
                    className={cn(
                      'ltr-num font-mono text-mono-lg tabular-nums',
                      urgent ? 'font-semibold text-warning-ink' : 'text-ink-600',
                    )}
                  >
                    {days !== null && days >= 1 ? `${days}d` : `${Math.round(h.hoursLeft)}h`}
                  </p>
                  <p className="eyebrow mt-[2px]">{h.willAutoRenew ? 'قبل التجديد' : 'قبل التوقف'}</p>
                </>
              )}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
