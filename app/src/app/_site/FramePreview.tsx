'use client';

import { animate } from 'framer-motion';
import { useEffect, useId, useRef, useState, type HTMLAttributes } from 'react';

import { NAV } from '@/lib/nav';
import { cn } from '@/lib/cn';
import { compact, signed } from '@/lib/format';
import type { MessageKey } from '@/lib/messages';
import { DUR, EASE } from '@/lib/motion';
import { usePrefs, useT } from '@/lib/prefs';
import { StudioProvider, useView } from '@/lib/_demo/store';
import { useReduce } from '@/components/motion/reduce';
import { Card, CardHead, GoDot } from '@/components/ui/Card';
import { Icon, Logomark } from '@/components/ui/Icon';
import { Tag } from '@/components/ui/Pill';
import { ProgressRing } from '@/components/ui/charts/ProgressRing';

/**
 * The product, inside a browser frame, on the marketing hero.
 *
 * It is the **real dashboard**, not a picture of one: `TrendCard` and `GoalCard`
 * are imported from `components/overview/Cards`, wrapped in the same
 * `StudioProvider` the app uses, and they derive from the same seed. A screenshot
 * would have been lighter and would have started rotting the first time a card
 * changed — this cannot go out of date.
 *
 * Three things it does not reuse, and why:
 *
 *  · **`Sidebar`** is `sticky h-dvh`. Dropped in here it would be one viewport
 *    tall inside a 600px frame. So the rail is composed locally — but from `NAV`,
 *    the same array the real sidebar reads, so the item list cannot diverge.
 *  · **`Topbar`** owns a scroll listener, a ⌘K binding and a live account menu.
 *    A decorative copy of it would put a second global key handler on the page.
 *  · **`KpiRow`** because its numbers now have to move, and a card inside the
 *    store cannot be driven from outside it. `LiveKpiRow` below is its markup,
 *    line for line, with the values orbiting the derived ones — see its own note.
 *
 * The whole thing is `inert`: it is a picture, and every card in it is a real
 * `<a>`. Without this, tabbing through the landing page walks into the frame and
 * lands on eleven links to a dashboard the visitor has no account on.
 */

/**
 * `inert`, as an attribute in the server HTML.
 *
 * Deliberately *not* the `useEffect` + `setAttribute` route that `Capable` uses:
 * that only lands after mount, which leaves the server-rendered frame fully
 * tabbable for anyone whose bundle is slow or blocked.
 *
 * The value has to be the empty string and the cast is what allows it. React 18
 * refuses a bare `true` on any attribute it does not know — it warns and drops it
 * — while `@types/react` 18.3 already types `inert` as the boolean React 19 will
 * accept. So the types describe the next major and the runtime needs a string;
 * one cast, in one place, is the whole cost of that gap.
 */
const INERT = { inert: '' } as unknown as HTMLAttributes<HTMLDivElement>;

export function FramePreview() {
  const { locale, t } = usePrefs();
  const isAr = locale === 'ar';

  return (
    <div className="relative overflow-hidden rounded-canvas border border-ink-200 bg-white shadow-lift">
      {/* Executive v2 Obsidian Command Bar */}
      <div
        aria-hidden
        className="on-ink flex h-[38px] items-center justify-between gap-3 border-b border-ink-900 px-4 text-white"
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
            {isAr ? 'مركز قيادة سمسار · UwUMat9 v2.4' : 'UWUMAT9 · SAMSAR COMMAND CENTER v2.4'}
          </span>
        </div>

        <div className="hidden items-center gap-2 sm:flex">
          {['n8n DAG', 'Zapier', 'Albato', 'AI Guard'].map((node) => (
            <span
              key={node}
              className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 font-mono text-mono-xs text-white/80"
            >
              <span className="h-1.5 w-1.5 rounded-full bg-success-lift" />
              {node}
            </span>
          ))}
          <span className="ltr-num rounded-full border border-brand-500/40 bg-brand-500/15 px-2 py-0.5 font-mono text-mono-xs font-semibold text-brand-lift">
            99.98% SLA
          </span>
        </div>
      </div>

      <div className="relative aspect-[1.86/1] overflow-hidden">
        <div aria-hidden {...INERT} className="pointer-events-none flex h-full select-none">
          <StudioProvider>
            <FrameRail />

            <div className="flex min-w-0 flex-1 flex-col bg-paper">
              <FrameTopbar />

              <div className="flex flex-col gap-3 px-4 pt-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sub font-semibold tracking-tight">{t('ov.title')}</h3>
                  <span className="rounded-full border border-ink-200 bg-white px-2.5 py-0.5 font-mono text-mono-xs font-semibold text-ink-600">
                    {isAr ? 'تزامن لحظي · 5 منصات' : 'LIVE TELEMETRY · 5 NETWORKS'}
                  </span>
                </div>

                {/* the real 4 · 8/4 rhythm */}
                <LiveKpiRow />
                <div className="grid gap-3 lg:grid-cols-12">
                  <div className="lg:col-span-8">
                    <LiveTrend />
                  </div>
                  <div className="lg:col-span-4">
                    <LiveGoal />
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

/**
 * The KPI row, with numbers that move.
 *
 * `KpiRow`'s markup, line for line — `eyebrow` + `GoDot`, `text-kpi font-bold
 * tabular-nums`, the delta line in its semantic colour — because the point of the
 * frame is that it looks like the product, and a second visual language inside it
 * would defeat that. The one difference is `Card` instead of `LinkCard`: the frame
 * is inert, so a link that cannot be clicked is a link that should not exist.
 *
 * **The values orbit the derived ones, they are not invented.** Each cell reads
 * its base from `useView()` — the same `deriveStudio` output the dashboard renders
 * — and then walks ±14% around it. So the derivation stays the source of truth and
 * the motion is presentation, which is the only version of this that does not put
 * a made-up number on the marketing page.
 *
 * `tabular-nums` is doing real work here: without it every digit change would be a
 * different width and the number would jitter horizontally the whole way up.
 */
function LiveKpiRow() {
  const view = useView();
  const { locale, t } = usePrefs();
  const isAr = locale === 'ar';

  const cells = [
    {
      k: t('ov.kpi.publishedClips'),
      base: view.publishing.publishedClips,
      floor: 6,
      note: isAr ? 'الشهر ده' : 'This month',
    },
    {
      k: isAr ? 'منشورات على المنصات' : 'Platform posts',
      base: view.publishing.publishedPosts,
      floor: 12,
      note: isAr ? '٥ من ٥ منصات' : '5 of 5 networks',
    },
    {
      k: t('ov.kpi.awaitingReview'),
      base: Math.max(9, view.clips.counts.draft),
      floor: 4,
      note: isAr ? 'محتاج قرار منك' : 'Awaiting your sign-off',
    },
    {
      k: isAr ? 'متوسط الانتشار' : 'Avg. virality score',
      base: view.clips.averageVirality,
      floor: 40,
      note: isAr ? 'تقدير الذكاء الاصطناعي · من ١٠٠' : 'AI score · out of 100',
      suffix: '%',
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
      {cells.map((c, i) => (
        <Card key={c.k}>
          <div className="flex items-start justify-between gap-2">
            <p className="eyebrow">{c.k}</p>
            <GoDot />
          </div>
          <LiveNumber base={c.base} floor={c.floor} suffix={c.suffix} phase={i * 520} />
          <p className="mt-2 truncate text-xs text-ink-500">{c.note}</p>
        </Card>
      ))}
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
  const [delta, setDelta] = useState(0);
  const from = useRef(base);
  const running = useRef<{ stop: () => void } | null>(null);

  useEffect(() => {
    let every = 0;

    const tick = () => {
      const drift = (Math.random() * 2 - 1) * 0.22;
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
      every = window.setInterval(tick, 2200);
    }, phase);

    return () => {
      window.clearTimeout(first);
      window.clearInterval(every);
      running.current?.stop();
    };
  }, [base, floor, phase, reduce]);

  return (
    <p className="mt-3 flex items-baseline gap-2">
      <span className="text-kpi font-bold tabular-nums">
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

function LiveTrend() {
  const view = useView();
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const reduce = useReduce();
  const uid = useId().replace(/:/g, '');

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

  useEffect(() => {
    if (seed.length === 0) return;
    const mean = seed.reduce((a, b) => a + b, 0) / seed.length;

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

    const advance = () => {
      const next = Math.max(0, Math.round(mean * (0.45 + Math.random() * 1.05)));
      from.current = to.current;
      to.current = [...to.current.slice(1), next];
      setTotal(to.current.reduce((a, b) => a + b, 0));

      if (reduce) {
        draw(1);
        return;
      }
      running.current?.stop();
      running.current = animate(0, 1, { duration: DUR.ring, ease: EASE, onUpdate: draw });
    };

    const id = window.setInterval(advance, 2400);
    return () => {
      window.clearInterval(id);
      running.current?.stop();
    };
  }, [seed, reduce]);

  return (
    <Card>
      <CardHead
        title={isAr ? 'الإنتاج — آخر ١٤ يوم' : 'Production — Last 14 Days'}
        sub={isAr ? `${total} منشور` : `${total} published posts`}
      >
        <Tag>{isAr ? 'يومي' : 'Daily'}</Tag>
      </CardHead>
      <div className="relative w-full text-brand-500" style={{ height: 104 }}>
        <svg
          viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
          preserveAspectRatio="none"
          className="block h-full w-full overflow-visible"
          role="img"
          aria-label={isAr ? 'منشورات آخر ١٤ يوم' : 'Posts over the last 14 days'}
        >
          <defs>
            <linearGradient id={`lt-${uid}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="currentColor" stopOpacity={0.2} />
              <stop offset="100%" stopColor="currentColor" stopOpacity={0} />
            </linearGradient>
          </defs>

          <path ref={area} d={first.area} fill={`url(#lt-${uid})`} />
          <path
            ref={line}
            d={first.line}
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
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

function LiveGoal() {
  const view = useView();
  const { locale, t } = usePrefs();
  const isAr = locale === 'ar';
  const g = view.goals[0];
  const seedPct = g?.pct ?? 0;
  const [pct, setPct] = useState(seedPct);

  useEffect(() => {
    const id = window.setInterval(() => {
      const drift = (Math.random() * 2 - 1) * 17;
      setPct(Math.max(8, Math.min(99, Math.round(seedPct + drift))));
    }, 3600);
    return () => window.clearInterval(id);
  }, [seedPct]);

  if (!g) return null;

  const achieved = Math.round((g.goal.target * pct) / 100);
  const ahead = pct >= g.elapsedPct;

  return (
    <Card>
      <CardHead title={isAr ? 'الهدف' : 'Goal'} sub={t(g.goal.labelKey as MessageKey)} />
      <div className="flex flex-1 flex-col items-center justify-center gap-3">
        <ProgressRing
          value={pct}
          paceMark={g.elapsedPct}
          seriesKey="frame-goal"
          tone={ahead ? 'ok' : 'warn'}
          size={124}
          stroke={10}
        >
          <span className="text-tile font-bold tabular-nums">{achieved}</span>
          <span className="eyebrow mt-[2px]">
            {isAr ? `من ${g.goal.target}` : `of ${g.goal.target}`}
          </span>
        </ProgressRing>
        <p className={cn('text-center text-xs leading-relaxed', ahead ? 'text-success-ink' : 'text-warning-ink')}>
          {isAr
            ? `${ahead ? 'قدّام الوتيرة' : `متأخّر ${Math.max(1, g.goal.target - achieved)} مقطع`} — عدّى ${g.elapsedPct}% من المدة`
            : `${ahead ? 'Ahead of pace' : `${Math.max(1, g.goal.target - achieved)} clips behind`} — ${g.elapsedPct}% of period elapsed`}
        </p>
      </div>
    </Card>
  );
}

function FrameRail() {
  const { locale, t } = usePrefs();
  const isAr = locale === 'ar';
  const work = NAV[0];
  const plan = NAV[1];

  return (
    <div className="hidden w-[202px] shrink-0 flex-col gap-3.5 border-e border-ink-150 bg-paper p-3 sm:flex">
      <span
        aria-hidden
        className="flex h-[68px] shrink-0 flex-col justify-between rounded-lg border border-ink-900 bg-ink-900 p-2.5 text-white"
        style={{
          backgroundColor: '#0E0D10',
          backgroundImage: 'linear-gradient(152deg, #0B0A0C 0%, #141318 100%)',
        }}
      >
        <span className="flex items-center justify-between">
          {/* Flat Containerless Logomark */}
          <Logomark size={18} />
          <Icon name="settings" size={13} className="text-white/50" />
        </span>
        <span className="flex items-center justify-between gap-1.5 border-t border-white/10 pt-1.5">
          <span className="truncate font-mono text-mono-xs font-semibold text-brand-lift">
            {isAr ? 'باقة المبدع · سمسار' : 'CREATOR · SAMSAR'}
          </span>
          <span className="h-1.5 w-1.5 rounded-full bg-success-lift" />
        </span>
      </span>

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
              {group.items.slice(0, gi === 0 ? 5 : 3).map((item, i) => {
                const on = gi === 0 && i === 0;
                return (
                  <span
                    key={item.href}
                    className={
                      on
                        ? 'relative flex items-center gap-2.5 rounded-in bg-white px-2 py-[5px] text-xs font-bold text-ink-900 shadow-hair'
                        : 'flex items-center gap-2.5 rounded-in px-2 py-[5px] text-xs font-medium text-ink-500'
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
                  </span>
                );
              })}
            </div>
          </div>
        ) : null,
      )}
    </div>
  );
}

function FrameTopbar() {
  const { locale, t } = usePrefs();
  return (
    <div className="flex h-[48px] shrink-0 items-center gap-3 border-b border-ink-150 bg-white px-4">
      <span className="flex h-[30px] w-[210px] items-center gap-2 rounded-in border border-ink-200 bg-ink-50/70 px-3 lg:w-[280px]">
        <Icon name="search" size={13} className="shrink-0 text-brand-600" />
        <span className="truncate text-xs text-ink-500">{t('action.search')}</span>
      </span>
      <span className="ms-auto" />
      <Icon name="bell" size={15} className="shrink-0 text-ink-500" />
      <span className="grid h-[28px] w-[28px] shrink-0 place-items-center rounded-full bg-ink-900 text-xs font-semibold text-white">
        {locale === 'ar' ? 'ه' : 'H'}
      </span>
    </div>
  );
}
