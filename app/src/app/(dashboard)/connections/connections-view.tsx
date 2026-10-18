'use client'

import { useEffect, useState, type ReactNode } from 'react'

import { cn } from '@/lib/cn'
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
import type { UwuState } from '@/components/uwu/Uwu'
import { useMascot } from '@/components/uwu/useMascot'
import { N8nConnectForm } from './n8n-connect-form'

type BrokerEngineKey = 'auto' | 'n8n' | 'zapier' | 'albato' | 'factory'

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
  const mascot = useMascot('connect_accounts')
  const [selectedEngine, setSelectedEngine] = useState<BrokerEngineKey>('auto')
  const [oauthFlash, setOauthFlash] = useState<UwuState | null>(null)

  const stateById = new Map<PlatformId, ConnectionState>(
    PLATFORM_ORDER.map((id) => [id, statuses.find((s) => s.id === id)?.state ?? 'disconnected']),
  )
  const connectedCount = PLATFORM_ORDER.filter((id) => stateById.get(id) === 'connected').length
  const openCount = PLATFORM_ORDER.length - connectedCount
  const missingAppConfig = view.connections.needsAppConfig.length
  const automation = view.automation

  useEffect(() => {
    if (outcome.ok) {
      setOauthFlash('connect_accounts')
      mascot.flash('connect_accounts', 4200)
      const t = window.setTimeout(() => setOauthFlash(null), 3500)
      return () => window.clearTimeout(t)
    }
    if (outcome.error) {
      const r = (outcome.reason ?? outcome.error).toLowerCase()
      const errState: UwuState = r.includes('zapier')
        ? 'zapier_problem'
        : r.includes('albato')
          ? 'albato_problem'
          : r.includes('n8n')
            ? 'n8n_problem'
            : 'problem'
      setOauthFlash(errState)
      mascot.flash(errState, 5000)
    }
  }, [outcome.ok, outcome.error, outcome.reason, mascot])

  const stateForEngine = (engine: BrokerEngineKey): UwuState => {
    if (engine === 'n8n') return automation.online ? 'connect_accounts' : 'n8n_problem'
    if (engine === 'zapier') return 'zapier_problem'
    if (engine === 'albato') return 'albato_problem'
    if (engine === 'factory') {
      return automation.failedRuns > 0 ? 'factory_problem' : 'connect_accounts'
    }
    if (oauthFlash) return oauthFlash
    if (!automation.online) return 'n8n_problem'
    if (automation.failedRuns > 0) return 'factory_problem'
    return 'connect_accounts'
  }

  const resolvedMascotState: UwuState = stateForEngine(selectedEngine)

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
    zapier_problem: {
      title: isAr ? 'فحص قناة Zapier Webhook' : 'Zapier Webhook Check',
      desc: isAr
        ? 'لم يتم تسجيل نبضة Webhook نشطة من Zapier بعد — أضف رابط الويبهوك لتفعيل المسار.'
        : 'No active Zapier webhook pulse recorded yet — add your webhook endpoint to activate the trigger.',
      tone: 'warn',
    },
    albato_problem: {
      title: isAr ? 'فحص وسيط Albato' : 'Albato Broker Check',
      desc: isAr
        ? 'بانتظار ربط مفتاح Albato Webhook لمزامنة الأحداث الثنائية مع لوحة التحكم.'
        : 'Waiting for Albato webhook secret to synchronize bi-directional events with the dashboard.',
      tone: 'warn',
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

  const activeStatus = mascotStatusText[resolvedMascotState] ?? defaultStatus

  return (
    <>
      <PageHeader
        title={
          isAr
            ? 'الاتصال والحسابات — سمسار الأتمتة'
            : 'Connections & Accounts — Automation Broker'
        }
        lede={
          isAr
            ? 'إدارة محركات الأتمتة (n8n · Zapier · Albato) وحسابات المنصات. كل المفاتيح تُخزَّن مشفّرة في الخزنة ولا تعود إلى المتصفح.'
            : 'Manage your automation engines (n8n · Zapier · Albato) and social platform accounts. All tokens are stored encrypted in the server vault and never return to the browser.'
        }
      />

      <RevealBlock>
        <div className="mb-4 flex flex-col justify-between gap-4 rounded-card border border-ink-150 bg-white p-4 shadow-card lg:flex-row lg:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill tone={activeStatus.tone}>
                {activeStatus.tone === 'ok'
                  ? isAr
                    ? 'متصل وآمن'
                    : 'Connected & Secure'
                  : isAr
                    ? 'يحتاج مراجعة'
                    : 'Needs Attention'}
              </StatusPill>
              <span className="ltr-num font-mono text-xs text-ink-500">
                engine: {selectedEngine} · {resolvedMascotState}
              </span>
            </div>
            <h2 className="mt-1.5 text-sub font-bold text-ink-900">{activeStatus.title}</h2>
            <p className="mt-1 max-w-prose text-body leading-relaxed text-ink-600">
              {activeStatus.desc}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 rounded-in border border-ink-150 bg-paper p-1.5">
            {(
              [
                { id: 'auto', label: isAr ? 'تلقائي' : 'Auto' },
                { id: 'n8n', label: 'n8n' },
                { id: 'zapier', label: 'Zapier' },
                { id: 'albato', label: 'Albato' },
                { id: 'factory', label: 'Factory' },
              ] as const
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setSelectedEngine(item.id)
                  const nextState = stateForEngine(item.id)
                  const info = mascotStatusText[nextState] ?? defaultStatus
                  mascot.flash(nextState, 4200, { title: info.title, message: info.desc })
                }}
                className={cn(
                  'rounded-sm px-2.5 py-1.5 text-xs font-semibold transition-colors',
                  selectedEngine === item.id
                    ? 'bg-ink-900 text-white shadow-hair'
                    : 'text-ink-600 hover:bg-white hover:text-ink-900',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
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
        <Card>
          <CardHead
            title="n8n"
            sub={isAr ? 'workflow واحد موحّد' : 'Unified automation workflow'}
          />
          <div className="grid gap-6 lg:grid-cols-2">
            <N8nConnectForm connection={n8n} />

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
                <KV
                  k={isAr ? 'تشغيلات فشلت (٢٤ ساعة)' : 'Failed Runs (24h)'}
                  v={automation.failedRuns}
                  mono
                />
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
