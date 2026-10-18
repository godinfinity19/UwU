'use client';

import { animate, AnimatePresence, motion } from 'framer-motion';
import { useEffect, useId, useRef, useState } from 'react';

import { NAV } from '@/lib/nav';
import { cn } from '@/lib/cn';
import { compact, signed } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { DUR, EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { StudioProvider, useView } from '@/lib/_demo/store';
import { useReduce } from '@/components/motion/reduce';
import { Card, CardHead, GoDot } from '@/components/ui/Card';
import { Icon, Logomark } from '@/components/ui/Icon';
import { ProgressRing } from '@/components/ui/charts/ProgressRing';
import { emitMascotEvent } from '@/components/uwu/useMascot';

const ENGINE_NODES = [
  { id: 'n8n', label: 'n8n DAG', latency: '14ms', boost: 1.0 },
  { id: 'zapier', label: 'Zapier', latency: '21ms', boost: 1.15 },
  { id: 'albato', label: 'Albato', latency: '19ms', boost: 1.08 },
  { id: 'guard', label: 'AI Guard', latency: '99.9%', boost: 1.24 },
] as const;

type EngineId = (typeof ENGINE_NODES)[number]['id'];

export function FramePreview() {
  const { locale, t } = usePrefs();
  const isAr = locale === 'ar';

  const [activeNav, setActiveNav] = useState<string>('/overview');
  const [activeEngine, setActiveEngine] = useState<EngineId>('n8n');
  const [selectedKpi, setSelectedKpi] = useState<number>(0);
  const [batchCount, setBatchCount] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const currentEngine =
    ENGINE_NODES.find((e) => e.id === activeEngine) ?? ENGINE_NODES[0];

  const handleTriggerBatch = () => {
    setBatchCount((c) => c + 1);
    emitMascotEvent({
      state: 'project_success',
      title: isAr ? 'تم إطلاق دفعة أتمتة جديدة' : 'Autonomous Batch Dispatched',
      message: isAr
        ? `تم توجيه 5 مقاطع عبر ${currentEngine.label} وتحديث المؤشرات الحية`
        : `Routed 5 cuts via ${currentEngine.label} and updated live telemetry`,
      durationMs: 3600,
    });
  };

  return (
    <div className="relative overflow-hidden rounded-canvas border border-ink-200 bg-white shadow-lift">
      {/* Executive v2 Obsidian Command Bar — 100% Interactive */}
      <div
        className="on-ink flex flex-wrap items-center justify-between gap-2 border-b border-ink-900 px-4 py-2 text-white"
        style={{
          backgroundColor: '#0E0D10',
          backgroundImage: 'linear-gradient(90deg, #0B0A0D 0%, #141318 50%, #0E0D10 100%)',
        }}
      >
        <div className="flex items-center gap-2.5">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-brand-500" />
            <span className="h-2 w-2 rounded-full bg-white/20" />
            <span className="h-2 w-2 rounded-full bg-white/20" />
          </span>
          <span className="h-3 w-px bg-white/15" />
          <span className="font-mono text-mono-xs font-semibold tracking-wider text-white/85">
            {isAr ? 'مركز قيادة سمسار التفاعلي · UwUMat9 v2.4' : 'UWUMAT9 · INTERACTIVE COMMAND SANDBOX v2.4'}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {ENGINE_NODES.map((node) => {
            const on = activeEngine === node.id;
            return (
              <button
                key={node.id}
                type="button"
                onClick={() => setActiveEngine(node.id)}
                className={cn(
                  'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-mono-xs transition-all duration-150',
                  on
                    ? 'border-brand-500 bg-brand-500/20 font-semibold text-white'
                    : 'border-white/10 bg-white/[0.05] text-white/75 hover:border-white/25 hover:text-white',
                )}
              >
                <span
                  className={cn(
                    'h-1.5 w-1.5 rounded-full',
                    on ? 'bg-brand-lift' : 'bg-success-lift',
                  )}
                />
                <span>{node.label}</span>
                {on ? <span className="text-brand-lift">· {node.latency}</span> : null}
              </button>
            );
          })}

          <button
            type="button"
            onClick={handleTriggerBatch}
            className="ltr-num inline-flex cursor-pointer items-center gap-1 rounded-full border border-brand-500/50 bg-brand-500 px-2.5 py-0.5 font-mono text-mono-xs font-semibold text-white transition-colors hover:bg-brand-600"
          >
            <Icon name="bolt" size={11} />
            <span>{isAr ? 'تشغيل دفعة حية' : 'Run Live Batch'}</span>
          </button>
        </div>
      </div>

      {/* Main Interactive Sandbox Area */}
      <div className="relative min-h-[460px] overflow-hidden">
        <div className="flex h-full">
          <StudioProvider>
            <FrameRail activeNav={activeNav} onSelectNav={setActiveNav} />

            <div className="flex min-w-0 flex-1 flex-col bg-paper pb-4">
              <FrameTopbar
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                onTriggerBatch={handleTriggerBatch}
              />

              <div className="flex flex-col gap-3 px-4 pt-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <h3 className="text-sub font-bold tracking-tight text-ink-900">
                      {activeNav === '/overview'
                        ? t('ov.title')
                        : activeNav === '/studio'
                          ? t('nav.studio')
                          : activeNav === '/pipeline'
                            ? t('nav.pipeline')
                            : activeNav === '/content'
                              ? t('nav.content')
                              : activeNav === '/calendar'
                                ? t('nav.calendar')
                                : activeNav === '/analytics'
                                  ? t('nav.analytics')
                                  : activeNav === '/goals'
                                    ? t('nav.goals')
                                    : t('nav.opportunities')}
                    </h3>
                    <span className="rounded-full border border-brand-200 bg-brand-50 px-2.5 py-0.5 font-mono text-mono-xs font-semibold text-brand-600">
                      {currentEngine.label} · {currentEngine.latency}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="rounded-full border border-ink-200 bg-white px-2.5 py-0.5 font-mono text-mono-xs font-semibold text-ink-600">
                      {isAr
                        ? 'اضغط على أي بطاقة أو مؤشر للتفاعل الحي'
                        : 'INTERACTIVE PREVIEW · CLICK ANY METRIC OR TAB'}
                    </span>
                  </div>
                </div>

                {/* Interactive KPI Row — Clicking any card selects it and morphs the chart */}
                <LiveKpiRow
                  selectedKpi={selectedKpi}
                  onSelectKpi={setSelectedKpi}
                  batchCount={batchCount}
                  engineBoost={currentEngine.boost}
                />

                {/* Bottom 8/4 Split: Interactive Trend Chart + Interactive Goal Ring */}
                <div className="grid gap-3 lg:grid-cols-12">
                  <div className="lg:col-span-8">
                    <LiveTrend
                      selectedKpi={selectedKpi}
                      batchCount={batchCount}
                      activeEngine={currentEngine.label}
                      onTriggerBatch={handleTriggerBatch}
                    />
                  </div>
                  <div className="lg:col-span-4">
                    <LiveGoal batchCount={batchCount} onBoost={handleTriggerBatch} />
                  </div>
                </div>
              </div>
            </div>
          </StudioProvider>
        </div>
      </div>
    </div>
  );
}

function LiveKpiRow({
  selectedKpi,
  onSelectKpi,
  batchCount,
  engineBoost,
}: {
  selectedKpi: number;
  onSelectKpi: (idx: number) => void;
  batchCount: number;
  engineBoost: number;
}) {
  const view = useView();
  const { locale, t } = usePrefs();
  const isAr = locale === 'ar';

  const cells = [
    {
      k: t('ov.kpi.publishedClips'),
      base: Math.round((view.publishing.publishedClips + batchCount * 5) * engineBoost),
      floor: 6,
      note: isAr ? 'هذا الشهر · اضغط لعرض المنحنى' : 'This month · Click to plot curve',
    },
    {
      k: isAr ? 'منشورات على المنصات' : 'Platform posts',
      base: Math.round((view.publishing.publishedPosts + batchCount * 12) * engineBoost),
      floor: 12,
      note: isAr ? '5 من 5 منصات متصلة' : '5 of 5 networks synced',
    },
    {
      k: t('ov.kpi.awaitingReview'),
      base: Math.max(2, view.clips.counts.draft + (batchCount % 4)),
      floor: 2,
      note: isAr ? 'جاهز للاعتماد الفوري' : 'Ready for 1-click sign-off',
    },
    {
      k: isAr ? 'متوسط الانتشار' : 'Avg. virality score',
      base: Math.min(99, Math.round(view.clips.averageVirality + batchCount * 2)),
      floor: 40,
      note: isAr ? 'تقدير الذكاء الاصطناعي · من 100' : 'AI score · out of 100',
      suffix: '%',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {cells.map((c, i) => {
        const active = selectedKpi === i;
        return (
          <button
            key={c.k}
            type="button"
            onClick={() => onSelectKpi(i)}
            className={cn(
              'group relative flex cursor-pointer flex-col justify-between rounded-card border p-4 text-start transition-all duration-150',
              active
                ? 'border-brand-500 bg-brand-50/35 shadow-card'
                : 'border-ink-200 bg-white shadow-hair hover:border-ink-300',
            )}
          >
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-3 top-0 h-[2px] rounded-full transition-opacity"
              style={{
                backgroundColor: '#E04F26',
                opacity: active ? 1 : 0,
              }}
            />
            <div className="flex w-full items-start justify-between gap-2">
              <p className={cn('eyebrow', active && 'text-brand-600')}>{c.k}</p>
              <GoDot />
            </div>
            <LiveNumber base={c.base} floor={c.floor} suffix={c.suffix} phase={i * 520} />
            <p className="mt-1.5 truncate text-xs text-ink-500">{c.note}</p>
          </button>
        );
      })}
    </div>
  );
}

function LiveNumber({
  base,
  floor,
  suffix,
  phase,
}: {
  base: number;
  floor: number;
  suffix?: string;
  phase: number;
}) {
  const { locale } = usePrefs();
  const reduce = useReduce();
  const [shown, setShown] = useState(base);
  const [delta, setDelta] = useState(8);
  const from = useRef(base);
  const running = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    const prev = from.current;
    from.current = base;
    if (reduce) {
      setShown(base);
      return;
    }
    running.current?.stop();
    running.current = animate(prev, base, {
      duration: 0.45,
      ease: EASE,
      onUpdate: (v) => setShown(Math.round(v)),
      onComplete: () => setShown(base),
    });
  }, [base, reduce]);

  useEffect(() => {
    let every = 0;

    const tick = () => {
      const drift = (Math.random() * 2 - 1) * 0.14;
      const next = Math.max(floor, Math.round(base * (1 + drift)));
      const prev = from.current;
      setDelta(prev === 0 ? 0 : Math.round(((next - prev) / prev) * 100));
      from.current = next;

      if (reduce) {
        setShown(next);
        return;
      }
      running.current?.stop();
      running.current = animate(prev, next, {
        duration: DUR.ring,
        ease: EASE,
        onUpdate: (v) => setShown(Math.round(v)),
        onComplete: () => setShown(next),
      });
    };

    const first = window.setTimeout(() => {
      tick();
      every = window.setInterval(tick, 2600);
    }, phase);

    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
      running.current?.stop();
    };
  }, [base, floor, phase, reduce]);

  return (
    <p className="mt-2.5 flex items-baseline gap-2">
      <span className="text-kpi font-bold tabular-nums text-ink-900">
        {compact(shown, locale)}
        {suffix ?? ''}
      </span>
      <span
        className={cn(
          'shrink-0 font-mono text-mono-lg tabular-nums transition-colors duration-240 ease-brand',
          delta > 0 ? 'text-success-ink' : delta < 0 ? 'text-critical-ink' : 'text-ink-400',
        )}
      >
        {signed(delta)}%
      </span>
    </p>
  );
}

const SPARK_W = 240;
const SPARK_H = 64;
const SPARK_PAD = 8;

function pathsFor(values: number[]): { line: string; area: string } {
  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(1, max - min);

  const pts = values.map((v, i) => {
    const x = values.length === 1 ? SPARK_W / 2 : (i / (values.length - 1)) * SPARK_W;
    const y = SPARK_H - SPARK_PAD - ((v - min) / span) * (SPARK_H - SPARK_PAD * 2);
    return { x, y };
  });

  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  return { line, area: `${line} L${SPARK_W},${SPARK_H} L0,${SPARK_H} Z` };
}

function LiveTrend({
  selectedKpi,
  batchCount,
  activeEngine,
  onTriggerBatch,
}: {
  selectedKpi: number;
  batchCount: number;
  activeEngine: string;
  onTriggerBatch: () => void;
}) {
  const view = useView();
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const reduce = useReduce();
  const uid = useId().replace(/:/g, '');
  const [range, setRange] = useState<'7D' | '14D' | '30D'>('14D');

  const line = useRef<SVGPathElement>(null);
  const area = useRef<SVGPathElement>(null);
  const tipHalo = useRef<SVGCircleElement>(null);
  const tipCore = useRef<SVGCircleElement>(null);
  const running = useRef<{ stop: () => void } | null>(null);

  const seed = view.publishing.trend;
  const from = useRef<number[]>(seed);
  const to = useRef<number[]>(seed);
  const [total, setTotal] = useState(() => seed.reduce((a, b) => a + b, 0));

  const first = pathsFor(seed);

  // Morph chart immediately when selectedKpi, range, or batchCount changes
  useEffect(() => {
    if (seed.length === 0) return;
    const mult = 1 + selectedKpi * 0.25 + batchCount * 0.18 + (range === '30D' ? 0.35 : range === '7D' ? -0.15 : 0);
    const nextSeries = seed.map((v, idx) =>
      Math.max(2, Math.round(v * mult + Math.sin(idx + selectedKpi + batchCount) * 4)),
    );
    from.current = to.current;
    to.current = nextSeries;
    setTotal(nextSeries.reduce((a, b) => a + b, 0));

    const draw = (progress: number) => {
      const blend = to.current.map((v, i) => {
        const f = from.current[i] ?? v;
        return f + (v - f) * progress;
      });
      const p = pathsFor(blend);
      line.current?.setAttribute('d', p.line);
      area.current?.setAttribute('d', p.area);

      const last = blend[blend.length - 1];
      if (last !== undefined) {
        const min = Math.min(...blend, 0);
        const span = Math.max(1, Math.max(...blend, 1) - min);
        const y = SPARK_H - SPARK_PAD - ((last - min) / span) * (SPARK_H - SPARK_PAD * 2);
        for (const dot of [tipHalo.current, tipCore.current]) dot?.setAttribute('cy', y.toFixed(1));
      }
    };

    if (reduce) {
      draw(1);
      return;
    }
    running.current?.stop();
    running.current = animate(0, 1, { duration: 0.52, ease: EASE, onUpdate: draw });
  }, [seed, selectedKpi, range, batchCount, reduce]);

  const kpiTitlesEn = ['Clip Production', 'Multi-Network Posts', 'Review Queue Velocity', 'Virality Curve'];
  const kpiTitlesAr = ['إنتاج المقاطع', 'النشر عبر المنصات', 'سرعة طابور الاعتماد', 'منحنى الانتشار'];

  return (
    <Card>
      <CardHead
        title={`${isAr ? kpiTitlesAr[selectedKpi] : kpiTitlesEn[selectedKpi]} — ${range}`}
        sub={
          isAr
            ? `${total} عملية عبر ${activeEngine}`
            : `${total} events routed via ${activeEngine}`
        }
      >
        <div className="flex items-center gap-1">
          {(['7D', '14D', '30D'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={cn(
                'cursor-pointer rounded-full px-2 py-0.5 font-mono text-mono-xs font-semibold transition-colors',
                range === r
                  ? 'bg-ink-900 text-white'
                  : 'bg-ink-100 text-ink-600 hover:bg-ink-200',
              )}
            >
              {r}
            </button>
          ))}
          <button
            type="button"
            onClick={onTriggerBatch}
            className="ms-1 cursor-pointer rounded-full bg-brand-50 px-2 py-0.5 font-mono text-mono-xs font-semibold text-brand-600 transition-colors hover:bg-brand-500 hover:text-white"
          >
            + Spike
          </button>
        </div>
      </CardHead>

      <div className="relative w-full text-brand-500" style={{ height: 108 }}>
        <svg
          viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
          preserveAspectRatio="none"
          className="block h-full w-full overflow-visible"
          role="img"
          aria-label={isAr ? 'منشورات آخر 14 يوم' : 'Posts over the last 14 days'}
        >
          <defs>
            <linearGradient id={`lt-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity={0.22} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
          </defs>

          <path ref={area} d={first.area} fill={`url(#lt-${uid})`} />
          <path
            ref={line}
            d={first.line}
            fill="none"
            stroke="currentColor"
            strokeWidth={2.2}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <circle ref={tipHalo} cx={SPARK_W} cy={SPARK_H / 2} r={4.5} fill="#FFFFFF" />
          <circle ref={tipCore} cx={SPARK_W} cy={SPARK_H / 2} r={2.75} fill="currentColor" />
        </svg>
      </div>
    </Card>
  );
}

function LiveGoal({
  batchCount,
  onBoost,
}: {
  batchCount: number;
  onBoost: () => void;
}) {
  const view = useView();
  const { locale, t } = usePrefs();
  const isAr = locale === 'ar';
  const g = view.goals[0];
  const seedPct = g?.pct ?? 68;
  const [pct, setPct] = useState(seedPct);

  useEffect(() => {
    setPct((prev) => Math.min(100, Math.max(seedPct, prev + batchCount * 6)));
  }, [batchCount, seedPct]);

  if (!g) return null;

  const achieved = Math.round((g.goal.target * pct) / 100);
  const ahead = pct >= g.elapsedPct;

  return (
    <Card>
      <CardHead title={isAr ? 'الهدف' : 'Goal'} sub={t(g.goal.labelKey as MessageKey)}>
        <button
          type="button"
          onClick={() => {
            setPct((p) => (p >= 98 ? seedPct : Math.min(100, p + 8)));
            onBoost();
          }}
          className="cursor-pointer rounded-full border border-ink-200 bg-ink-50 px-2 py-0.5 font-mono text-mono-xs font-semibold text-ink-800 transition-colors hover:border-brand-500 hover:bg-brand-500 hover:text-white"
        >
          {isAr ? '+ مقطع' : '+1 Clip'}
        </button>
      </CardHead>
      <div className="flex flex-1 flex-col items-center justify-center gap-2.5">
        <ProgressRing
          value={pct}
          paceMark={g.elapsedPct}
          seriesKey="frame-goal"
          tone={ahead ? 'ok' : 'warn'}
          size={116}
          stroke={10}
        >
          <span className="text-tile font-bold tabular-nums">{achieved}</span>
          <span className="eyebrow mt-[2px]">
            {isAr ? `من ${g.goal.target}` : `of ${g.goal.target}`}
          </span>
        </ProgressRing>
        <p className={cn('text-center text-xs leading-relaxed', ahead ? 'text-success-ink' : 'text-warning-ink')}>
          {isAr
            ? `${ahead ? 'متقدم عن الوتيرة' : `متأخر ${Math.max(1, g.goal.target - achieved)} مقطع`} — مرّ ${g.elapsedPct}% من المدة`
            : `${ahead ? 'Ahead of pace' : `${Math.max(1, g.goal.target - achieved)} clips behind`} — ${g.elapsedPct}% elapsed`}
        </p>
      </div>
    </Card>
  );
}

function FrameRail({
  activeNav,
  onSelectNav,
}: {
  activeNav: string;
  onSelectNav: (href: string) => void;
}) {
  const { locale, t } = usePrefs();
  const isAr = locale === 'ar';
  const work = NAV[0];
  const plan = NAV[1];
  const [planTier, setPlanTier] = useState<'CREATOR' | 'AGENCY' | 'STARTER'>('CREATOR');

  return (
    <div className="hidden w-[202px] shrink-0 flex-col gap-3.5 border-e border-ink-150 bg-paper p-3 sm:flex">
      <button
        type="button"
        onClick={() =>
          setPlanTier((p) => (p === 'CREATOR' ? 'AGENCY' : p === 'AGENCY' ? 'STARTER' : 'CREATOR'))
        }
        className="flex h-[68px] shrink-0 cursor-pointer flex-col justify-between rounded-lg border border-ink-900 bg-ink-900 p-2.5 text-start text-white transition-transform hover:scale-[1.01]"
        style={{
          backgroundColor: '#0E0D10',
          backgroundImage: 'linear-gradient(152deg, #0B0A0C 0%, #141318 100%)',
        }}
      >
        <span className="flex w-full items-center justify-between">
          {/* Flat Containerless Logomark */}
          <Logomark size={18} />
          <Icon name="settings" size={13} className="text-white/50" />
        </span>
        <span className="flex w-full items-center justify-between gap-1.5 border-t border-white/10 pt-1.5">
          <span className="truncate font-mono text-mono-xs font-semibold text-brand-lift">
            {isAr ? `باقة ${planTier} · سمسار` : `${planTier} · SAMSAR`}
          </span>
          <span className="h-1.5 w-1.5 rounded-full bg-success-lift" />
        </span>
      </button>

      {[work, plan].map((group, gi) =>
        group ? (
          <div key={group.labelKey}>
            <div className="mb-1 flex items-center gap-1.5 px-1.5">
              <span className="font-mono text-mono-xs font-bold text-brand-600">
                0{gi + 1}
              </span>
              <p className="truncate font-mono text-mono-xs font-semibold uppercase tracking-widest text-ink-500">
                {t(group.labelKey)}
              </p>
              <span aria-hidden className="h-px flex-1 bg-ink-150" />
            </div>
            <div className="ms-1.5 flex flex-col gap-0.5 border-s border-ink-200 ps-2">
              {group.items.slice(0, gi === 0 ? 5 : 3).map((item) => {
                const on = activeNav === item.href;
                return (
                  <button
                    key={item.href}
                    type="button"
                    onClick={() => onSelectNav(item.href)}
                    className={
                      on
                        ? 'relative flex w-full cursor-pointer items-center gap-2.5 rounded-in bg-white px-2 py-[5px] text-start text-xs font-bold text-ink-900 shadow-hair'
                        : 'flex w-full cursor-pointer items-center gap-2.5 rounded-in px-2 py-[5px] text-start text-xs font-medium text-ink-500 transition-colors hover:bg-white/60 hover:text-ink-900'
                    }
                  >
                    {on ? (
                      <span aria-hidden className="absolute -start-[9px] bottom-1 top-1 w-[2px] rounded-full bg-brand-500" />
                    ) : null}
                    <Icon
                      name={item.icon}
                      size={14}
                      className={cn('shrink-0', on ? 'text-brand-600' : 'text-ink-400')}
                    />
                    <span className="truncate">{t(item.labelKey)}</span>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null,
      )}
    </div>
  );
}

function FrameTopbar({
  searchQuery,
  onSearchChange,
  onTriggerBatch,
}: {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onTriggerBatch: () => void;
}) {
  const { locale, t } = usePrefs();
  const isAr = locale === 'ar';
  const [notifOpen, setNotifOpen] = useState(false);

  return (
    <div className="relative flex h-[48px] shrink-0 items-center gap-3 border-b border-ink-150 bg-white px-4">
      <label className="flex h-[30px] w-[200px] items-center gap-2 rounded-in border border-ink-200 bg-ink-50/70 px-3 focus-within:border-brand-500 focus-within:bg-white lg:w-[280px]">
        <Icon name="search" size={13} className="shrink-0 text-brand-600" />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => onSearchChange(e.target.value)}
          placeholder={t('action.search')}
          className="w-full border-0 bg-transparent text-xs text-ink-900 outline-none placeholder:text-ink-500"
        />
      </label>

      <span className="ms-auto" />

      <button
        type="button"
        onClick={() => {
          setNotifOpen((v) => !v);
          onTriggerBatch();
        }}
        aria-label={isAr ? 'التنبيهات الحية' : 'Live notifications'}
        className="relative cursor-pointer p-1 text-ink-500 transition-colors hover:text-brand-600"
      >
        <Icon name="bell" size={16} />
        <span className="absolute end-0.5 top-0.5 h-1.5 w-1.5 rounded-full bg-brand-500" />
      </button>

      <AnimatePresence>
        {notifOpen ? (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="on-ink absolute end-4 top-[46px] z-30 rounded-card border border-ink-900 bg-ink-900 px-3 py-2 font-mono text-mono-xs text-white shadow-lift"
          >
            {isAr
              ? '✓ تم مزامنة 5 منصات وتحديث مسارات n8n'
              : '✓ 5 networks synced · n8n DAG healthy'}
          </motion.div>
        ) : null}
      </AnimatePresence>

      <span className="grid h-[28px] w-[28px] shrink-0 place-items-center rounded-full bg-ink-900 text-xs font-semibold text-white">
        {locale === 'ar' ? 'ه' : 'H'}
      </span>
    </div>
  );
}
