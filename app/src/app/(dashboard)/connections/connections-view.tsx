'use client'

import { useEffect, useState, type ReactNode } from 'react'

import { cn } from '@/lib/cn'
import {
  ENGINE_ORDER,
  ENGINE_REGISTRY,
  isBuiltEngine,
  tally,
  type BuiltEngineId,
  type EngineId,
} from '@/lib/engines/registry'
import { since } from '@/lib/format'
import { PLATFORM_ORDER } from '@/lib/platforms/registry'
import type { ConnectionState, PlatformId, PlatformStatus } from '@/lib/platforms/types'
import { usePrefs } from '@/lib/prefs'
import { useStudio } from '@/lib/studio/provider'
import type { N8nConnection } from '@/types/db'
import { RevealBlock } from '@/components/motion/Reveal'
import { PlatformGrid } from '@/components/platforms/platform-grid'
import { PageHeader } from '@/components/shell/PageHeader'
import { CapabilityNote } from '@/components/ui/Capability'
import { Card, CardHead } from '@/components/ui/Card'
import { Icon } from '@/components/ui/Icon'
import { StatusPill } from '@/components/ui/Pill'
import { SoonBadge } from '@/components/ui/SoonBadge'
import type { UwuState } from '@/components/uwu/Uwu'
import { useMascot } from '@/components/uwu/useMascot'
import { N8nConnectForm } from './n8n-connect-form'

/** The server-read rows an engine container needs. One field per built engine. */
type EngineRows = { n8n: N8nConnection | null }

/**
 * One real container per built engine. Keyed by `BuiltEngineId`, so flipping an
 * engine to `built` in `lib/engines/registry` does not compile until its
 * container exists here — a built engine can never render as an empty card, and
 * a soon one can never be handed a form by mistake.
 */
const BUILT_ENGINE_CONTAINERS: { [K in BuiltEngineId]: (rows: EngineRows) => ReactNode } = {
  n8n: ({ n8n }) => <N8nContainer connection={n8n} />,
}

/**
 * What the status card says, from real rows only and in this order: the OAuth
 * round-trip that just came back, the n8n heartbeat, then the clip factory's
 * failed runs. The engine tab row that used to sit beside it is gone — two of
 * its tabs announced checks on Zapier and Albato, which have no adapter to
 * check (ADR-058), and the factory's one real fact, failed runs, is read here
 * and in the n8n container below.
 */
function statusStateFor(automation: { online: boolean; failedRuns: number }, oauthFlash: UwuState | null): UwuState {
  if (oauthFlash) return oauthFlash
  if (!automation.online) return 'n8n_problem'
  if (automation.failedRuns > 0) return 'factory_problem'
  return 'connect_accounts'
}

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
  const { locale, t } = usePrefs()
  const mascot = useMascot('connect_accounts')
  const [oauthFlash, setOauthFlash] = useState<UwuState | null>(null)

  const stateById = new Map<PlatformId, ConnectionState>(
    PLATFORM_ORDER.map((id) => [id, statuses.find((s) => s.id === id)?.state ?? 'disconnected']),
  )
  const connectedCount = PLATFORM_ORDER.filter((id) => stateById.get(id) === 'connected').length
  const openCount = PLATFORM_ORDER.length - connectedCount
  const missingAppConfig = view.connections.needsAppConfig.length
  const automation = view.automation
  const engineCount = tally(ENGINE_ORDER)

  useEffect(() => {
    if (outcome.ok) {
      setOauthFlash('connect_accounts')
      mascot.flash('connect_accounts', 4200)
      const timer = window.setTimeout(() => setOauthFlash(null), 3500)
      return () => window.clearTimeout(timer)
    }
    if (outcome.error) {
      const r = (outcome.reason ?? outcome.error).toLowerCase()
      const errState: UwuState = r.includes('n8n') ? 'n8n_problem' : 'problem'
      setOauthFlash(errState)
      mascot.flash(errState, 5000)
    }
  }, [outcome.ok, outcome.error, outcome.reason, mascot])

  const isAr = locale === 'ar'

  const defaultStatus = {
    title: isAr ? 'السمسار متّصل وجاهز للمزامنة' : 'Automation Broker Connected & Ready',
    desc: isAr
      ? 'جميع القنوات المربوطة ومفاتيح OAuth محمية بتشفير AES-256-GCM داخل الخزنة.'
      : 'All connected channels and OAuth tokens are encrypted with AES-256-GCM inside the vault.',
    tone: 'ok' as const,
  }

  const mascotStatusText: Record<string, { title: string; desc: string; tone: 'ok' | 'warn' | 'bad' }> = {
    connect_accounts: defaultStatus,
    n8n_problem: {
      title: isAr ? 'تنبيه اتصال محرك n8n' : 'n8n Engine Connection Alert',
      desc: isAr
        ? 'محرك n8n غير متصل أو لم يرسل نبضة مؤخرًا — تحقّق من عنوان الخادم ومفتاح الربط أدناه.'
        : 'n8n engine is offline or has not sent a recent heartbeat — verify your instance URL and secret below.',
      tone: 'bad',
    },
    factory_problem: {
      title: isAr ? 'تنبيه في خط إنتاج المقاطع (Factory)' : 'Content Factory Pipeline Alert',
      desc: isAr
        ? `تم رصد ${automation.failedRuns} تشغيلة متعثّرة خلال ٢٤ ساعة — راجع سجل التشغيلات لإعادة المحاولة.`
        : `${automation.failedRuns} failed run(s) detected in the last 24h — check the run logs to retry.`,
      tone: 'bad',
    },
    problem: {
      title: isAr ? 'تعذّر إتمام عملية الربط' : 'Connection Authentication Failed',
      desc: isAr
        ? 'حدث خطأ أثناء مصادقة الحساب — يرجى المحاولة مرة أخرى.'
        : 'An error occurred while authenticating the account — please try again.',
      tone: 'bad',
    },
  }

  const activeStatus = mascotStatusText[statusStateFor(automation, oauthFlash)] ?? defaultStatus

  return (
    <>
      <PageHeader
        title={
          isAr
            ? 'الاتصال والحسابات — سمسار الأتمتة'
            : 'Connections & Accounts — Automation Broker'
        }
        lede={t('conn.lede')}
      />

      <RevealBlock>
        <div className="mb-4 rounded-card border border-ink-150 bg-white p-4 shadow-card">
          <StatusPill tone={activeStatus.tone}>
            {activeStatus.tone === 'ok'
              ? isAr
                ? 'متصل وآمن'
                : 'Connected & Secure'
              : isAr
                ? 'يحتاج مراجعة'
                : 'Needs Attention'}
          </StatusPill>
          <h2 className="mt-1.5 text-sub font-bold text-ink-900">{activeStatus.title}</h2>
          <p className="mt-1 max-w-prose text-body leading-relaxed text-ink-600">
            {activeStatus.desc}
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-4 rounded-card border border-ink-150 bg-white p-5 sm:grid-cols-4">
          <Stat
            k={isAr ? 'منصات موصولة' : 'Connected Platforms'}
            v={connectedCount}
            d={
              isAr
                ? `من ${PLATFORM_ORDER.length} منصات مسجّلة`
                : `of ${PLATFORM_ORDER.length} registered platforms`
            }
            tone={connectedCount > 0 ? 'ok' : 'warn'}
          />
          <Stat
            k={isAr ? 'بانتظار الربط' : 'Pending Connection'}
            v={openCount}
            d={
              openCount > 0
                ? isAr
                  ? 'النشر يتخطّاها'
                  : 'Skipped during publish'
                : isAr
                  ? 'كلها موصولة'
                  : 'All connected'
            }
            tone={openCount > 0 ? 'warn' : 'ok'}
          />
          <Stat
            k={isAr ? 'بيانات تطبيق ناقصة' : 'Missing App Credentials'}
            v={missingAppConfig}
            d={isAr ? 'تحتاج إدخالًا مرة واحدة' : 'One-time setup required'}
            tone={missingAppConfig > 0 ? 'warn' : undefined}
          />
          <Stat
            k="n8n"
            v={automation.online ? (isAr ? 'يعمل' : 'Online') : isAr ? 'متوقف' : 'Offline'}
            d={
              automation.lastPulse
                ? isAr
                  ? `آخر نبضة ${since(automation.lastPulse, locale)}`
                  : `Last pulse ${since(automation.lastPulse, locale)}`
                : isAr
                  ? 'لا نبضة بعد'
                  : 'No pulse yet'
            }
            tone={automation.online ? 'ok' : 'bad'}
          />
        </dl>
      </RevealBlock>

      <div className="flex flex-col gap-5">
        <RevealBlock delay={0.04}>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-sub font-semibold">
                {isAr ? 'حسابات المنصات' : 'Social Platform Accounts'}
              </h2>
              <p className="mt-2 max-w-prose text-body leading-relaxed text-ink-500">
                {isAr
                  ? 'كل منصة لها حاوية بحالتها اللحظية — اضغط على أي منصة لربطها أو لعرض تحليلاتها وأفضل أوقات النشر.'
                  : 'Each platform container shows its live OAuth state — click any platform to connect it or inspect analytics and best posting times.'}
              </p>
            </div>
            <StatusPill tone={connectedCount > 0 ? 'ok' : 'muted'} className="mb-1">
              <span className="ltr">
                {connectedCount}/{PLATFORM_ORDER.length}
              </span>{' '}
              {isAr ? 'متصلة' : 'connected'}
            </StatusPill>
          </div>
        </RevealBlock>

        <PlatformGrid initialStatuses={statuses} />
      </div>

      <RevealBlock delay={0.12}>
        <section aria-labelledby="engines-title" className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div className="min-w-0">
              <h2 id="engines-title" className="text-sub font-semibold">
                {t('conn.engines.title')}
              </h2>
              <p className="mt-2 max-w-prose text-body leading-relaxed text-ink-500">{t('conn.engines.lede')}</p>
            </div>
            <StatusPill tone={engineCount.built > 0 ? 'ok' : 'muted'} className="mb-1">
              {t('conn.engines.available', { n: engineCount.built, total: ENGINE_ORDER.length })}
            </StatusPill>
          </div>

          {/* ENGINE_ORDER is the registry's order: what works first, then what is
              coming. A built engine spans the row with its real container; the
              soon ones line up underneath, locked. */}
          <div className="grid gap-4 sm:grid-cols-3">
            {ENGINE_ORDER.map((id) =>
              isBuiltEngine(id) ? (
                <div key={id} className="sm:col-span-3">
                  {BUILT_ENGINE_CONTAINERS[id]({ n8n })}
                </div>
              ) : (
                <LockedEngine key={id} id={id} />
              ),
            )}
          </div>
        </section>
      </RevealBlock>

      <RevealBlock delay={0.16}>
        <Card>
          <CardHead title={isAr ? 'الفصل' : 'Disconnecting Accounts'} />
          <CapabilityNote id="connections.disconnect" />
          <p className="mt-3 max-w-prose text-xs leading-relaxed text-ink-500">
            {isAr
              ? 'فيسبوك وحده هو الذي يمسح صف التوكن المشفّر فعلًا. الباقي يزيل بيانات التطبيق ويترك التوكن — أي أن الحاوية تقول «غير متصل» والدخول ما يزال يعمل. هذا البند في أول قائمة الإصلاحات.'
              : 'Facebook currently purges the encrypted token row on disconnect; remaining platforms clear app metadata first while token revocation is queued in our security roadmap.'}
          </p>
        </Card>
      </RevealBlock>
    </>
  )
}

/* ── the engine containers ────────────────────────────────────────────────── */

/** n8n — built: the connect form and the live status, exactly as before the containers. */
function N8nContainer({ connection }: { connection: N8nConnection | null }) {
  const { view } = useStudio()
  const { locale } = usePrefs()
  const automation = view.automation
  const isAr = locale === 'ar'

  return (
    <Card>
      <CardHead title="n8n" sub={isAr ? 'workflow واحد موحّد' : 'Unified automation workflow'} />
      <div className="grid gap-6 lg:grid-cols-2">
        <N8nConnectForm connection={connection} />

        <div className="flex flex-col gap-4">
          <dl>
            <KV
              k={isAr ? 'الحالة' : 'Status'}
              v={
                <StatusPill tone={automation.online ? 'ok' : 'bad'}>
                  {automation.online
                    ? isAr
                      ? 'متصل'
                      : 'Connected'
                    : isAr
                      ? 'مفصول'
                      : 'Disconnected'}
                </StatusPill>
              }
            />
            <KV
              k={isAr ? 'الـworkflow' : 'Workflow'}
              v={
                view.data.n8n.workflowInstalled
                  ? isAr
                    ? 'مثبّت'
                    : 'Installed'
                  : isAr
                    ? 'غير مثبّت'
                    : 'Not installed'
              }
            />
            <KV
              k={isAr ? 'آخر نبضة' : 'Last Heartbeat'}
              v={automation.lastPulse ? since(automation.lastPulse, locale) : '—'}
            />
            <KV k={isAr ? 'تشغيلات فشلت (٢٤ ساعة)' : 'Failed Runs (24h)'} v={automation.failedRuns} mono />
            <KV
              k={isAr ? 'المداخل' : 'Webhook Endpoints'}
              v={<span className="ltr">clip-job · latest · publish</span>}
              mono
            />
          </dl>

          <p className="flex items-start gap-2 rounded-in border border-info-line bg-info-wash/60 px-3 py-2 text-xs leading-relaxed text-info-ink">
            <Icon name="lock" size={13} className="mt-[2px] shrink-0" />
            <span>
              {isAr
                ? 'الجدولة تعيش في لوحة التحكم لا في n8n، لأن إطلاق منشور يحتاج توكن مفكوكًا — وn8n لا يستطيع فك الخزنة. n8n يدق الجرس فقط، ولوحة التحكم هي التي تعمل. النتيجة: آلية جدولة واحدة موحّدة لكل المنصات.'
                : 'Scheduling lives inside the dashboard rather than n8n because publishing requires decrypted OAuth tokens — and n8n never has access to the vault. n8n triggers the clock while the dashboard executes, giving you one unified scheduler across all platforms.'}
            </span>
          </p>
        </div>
      </div>
    </Card>
  )
}

/**
 * An engine that is not built (ADR-058): shown, named, labelled — and unable to
 * act. It holds no control, so nothing in it can call anything and nothing in it
 * takes keyboard focus; `aria-disabled` tells assistive tech it is unavailable
 * and `aria-describedby` reads out why.
 *
 * Deliberately NOT `inert` on the container. `Capable` makes only the *control*
 * inert and keeps the reason outside it; `inert` on the whole box would also
 * drop the name and the reason from the accessibility tree — hiding the engine
 * from exactly the people the badge is written for, which ADR-058 rules out.
 * When this container grows a real control, that control goes inside `Capable`'s
 * pattern: inert box, reason outside.
 */
function LockedEngine({ id }: { id: EngineId }) {
  const { t } = usePrefs()
  const { name } = ENGINE_REGISTRY[id]
  const titleId = `engine-${id}-title`
  const noteId = `engine-${id}-note`

  return (
    <section
      role="group"
      aria-labelledby={titleId}
      aria-describedby={noteId}
      aria-disabled="true"
      className="flex flex-col gap-3 rounded-card border border-dashed border-ink-300 bg-ink-50 p-5"
    >
      <header className="flex items-center justify-between gap-3">
        <h3 id={titleId} className="truncate text-card font-semibold text-ink-700">
          <bdi>{name}</bdi>
        </h3>
        <SoonBadge id={id} />
      </header>
      <p id={noteId} className="text-xs leading-relaxed text-ink-600">
        {t('conn.engines.soonNote', { name })}
      </p>
    </section>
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

/* The token-renewal taxonomy (`RENEWAL_COPY` + `TokenRenewal`) used to live
   here and is deleted, not commented out. It rendered five rows classifying how
   each platform's token renews, with no action on any row — reference material
   occupying the page's best vertical space. What mattered from it (when a token
   dies, and whether it can renew itself) belongs on the platform's own card,
   where you already are at the moment it matters. */
