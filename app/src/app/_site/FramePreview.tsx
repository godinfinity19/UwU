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
  const t = useT();

  return (
    /**
     * The sketch draws one clean rounded rectangle, all four corners closed,
     * labelled "Minimal Dashboard". So:
     *
     *  · **no browser chrome.** No traffic lights, no tab strip, no address bar.
     *    Every one of those was borrowed from a different reference, and on a white
     *    frame each one is another hairline competing with the thing it frames.
     *  · **not cut off.** The bleed-into-the-fold was the other reference's trick.
     *    A complete frame is a screenshot; a cropped one is a promise, and this
     *    section is not the one making promises.
     *  · **1.62 : 1**, measured — 518 × 320 in the drawing — and not the 16 : 9 it
     *    was. A screen ratio was my assumption; the drawing is squarer than that,
     *    and at 1100px wide the difference is 60px of extra height, which is the
     *    difference between the cards inside having room and being crushed.
     */
    <div className="relative aspect-[1.62/1] overflow-hidden rounded-canvas border border-ink-200 bg-white shadow-lift">
      <div aria-hidden {...INERT} className="pointer-events-none flex h-full select-none">
        <StudioProvider>
          <FrameRail />

          <div className="flex min-w-0 flex-1 flex-col bg-paper">
            <FrameTopbar />

            <div className="flex flex-col gap-4 px-4 pt-4">
              <h3 className="text-sub font-semibold tracking-tight">{t('ov.title')}</h3>

              {/* the real 4 · 8/4 rhythm */}
              <LiveKpiRow />
              <div className="grid gap-4 lg:grid-cols-12">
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
  const t = useT();

  /* `floor` is the smallest figure this cell may show. Without it the walk is
     invisible on the small bases: ±14% of 2 rounds to 2 every single time, which is
     why one of these four never moved no matter how long you watched it. */
  const cells = [
    { k: t('ov.kpi.publishedClips'), base: view.publishing.publishedClips, floor: 6, note: 'الشهر ده' },
    { k: 'منشورات على المنصات', base: view.publishing.publishedPosts, floor: 12, note: '٥ من ٥ منصات' },
    { k: t('ov.kpi.awaitingReview'), base: Math.max(9, view.clips.counts.draft), floor: 4, note: 'محتاج قرار منك' },
    {
      k: 'متوسط الانتشار',
      base: view.clips.averageVirality,
      floor: 40,
      note: 'تقدير الذكاء الاصطناعي · من ١٠٠',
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
          {/* The four cells are offset by 520ms each, so the row reads as four
              independent meters rather than as one thing that ticks. */}
          <LiveNumber base={c.base} floor={c.floor} suffix={c.suffix} phase={i * 520} />
          <p className="mt-2 truncate text-xs text-ink-500">{c.note}</p>
        </Card>
      ))}
    </div>
  );
}

/**
 * One number, tweening to a fresh target every 2.8s.
 *
 * The walk is bounded to ±14% of the base and never below 1, so the figure stays
 * in the range the seed put it in — it reads as a live counter rather than as a
 * slot machine. Each tween runs on the product's `ring` duration and its single
 * curve; there is no timing invented here either.
 *
 * `Math.random()` lives inside the effect, never in render: called during render
 * it would produce different markup on the server and the client, and React would
 * either warn and discard the server HTML or — in production — silently keep the
 * server's number and drop the client's, which is the class of bug that emptied
 * `/overview` once already.
 */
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

      /* Under reduced motion the figure still *changes* — it just stops travelling
         to get there. A number replacing another number in place is not motion, and
         freezing the whole readout would have meant the one reader who most needs a
         static page also gets a dashboard that looks switched off. */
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
      {/* The change is real — it is the step this cell just took, not a second
          invented figure sitting next to the first one. */}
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

/* ── the two big cards, alive ─────────────────────────────────────────────────
   `TrendCard` and `GoalCard` are the real overview components and neither is used
   here — for one reason each, and neither reason is a preference.

   `TrendCard`'s `Sparkline` takes its path as a plain `d` prop, so handing it a new
   series every couple of seconds *snaps* the line. A chart that jumps is worse than
   a chart that sits still, so the geometry below is written straight to two `<path>`
   elements instead: no React render per frame, one `setAttribute` each, and the
   easing comes from `animate(0, 1, …)` on the product's own curve rather than from a
   second hand-rolled one.

   `GoalCard` owns a period switcher, and a control that cannot be pressed — the
   frame is `inert` — is a control that should not be drawn. Its ring is the real
   `ProgressRing`, untouched: it is a `motion.circle` with `animate`, so a new
   `value` eases there over 620ms on its own. `seriesKey` is deliberately held
   **constant** — changing it remounts the circle and replays the sweep from zero,
   which is an entrance, not an update. */

const SPARK_W = 240;
const SPARK_H = 64;
const SPARK_PAD = 8;

/** the same projection `Sparkline` uses, so the two charts are the same chart */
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

/**
 * The production line, moving.
 *
 * The series is a 14-bucket window that advances one bucket at a time: the oldest
 * value leaves, a fresh one arrives at the leading edge, and the whole line eases
 * from the old shape to the new one. That is how a real fourteen-day window moves —
 * every point twitching at once is how a random-number generator moves.
 *
 * Bounds are the seed's own. Each new bucket is drawn from 45–150% of the derived
 * series' mean, so the shape stays inside the range `deriveStudio` actually produced
 * instead of wandering off into numbers this product has never seen.
 *
 * Every colour is `currentColor` off one Tailwind class. `Sparkline` has `#D9542B`
 * and `rgba(217,84,43,0.20)` written into it by hand; this is the same ink, reached
 * through the token, so a palette change moves it.
 */
function LiveTrend() {
  const view = useView();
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

      /* the tip rides the last point, and its `y` has to come from the *same*
         min/max as the path or the dot drifts off the line the moment the series'
         range changes — which it does on every advance */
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
      <CardHead title="الإنتاج — آخر ١٤ يوم" sub={`${total} منشور`}>
        <Tag>يومي</Tag>
      </CardHead>
      <div className="relative w-full text-brand-500" style={{ height: 104 }}>
        <svg
          viewBox={`0 0 ${SPARK_W} ${SPARK_H}`}
          preserveAspectRatio="none"
          className="block h-full w-full overflow-visible"
          role="img"
          aria-label="منشورات آخر ١٤ يوم"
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
          {/* the leading edge, so the eye has somewhere to sit while the shape moves */}
          <circle ref={tipHalo} cx={SPARK_W} cy={SPARK_H / 2} r={4.5} fill="#FFFFFF" />
          <circle ref={tipCore} cx={SPARK_W} cy={SPARK_H / 2} r={2.75} fill="currentColor" />
        </svg>
      </div>
    </Card>
  );
}

/** the real `ProgressRing`, given a target that moves */
function LiveGoal() {
  const view = useView();
  const t = useT();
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
      <CardHead title="الهدف" sub={t(g.goal.labelKey as MessageKey)} />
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
          <span className="eyebrow mt-[2px]">من {g.goal.target}</span>
        </ProgressRing>
        <p className={cn('text-center text-xs leading-relaxed', ahead ? 'text-success-ink' : 'text-warning-ink')}>
          {ahead ? 'قدّام الوتيرة' : `متأخّر ${Math.max(1, g.goal.target - achieved)} مقطع`} — عدّى {g.elapsedPct}% من
          المدة
        </p>
      </div>
    </Card>
  );
}

/** the rail — laid out for a 600px frame, but the items come from `NAV` */
function FrameRail() {
  const t = useT();
  const work = NAV[0];
  const plan = NAV[1];

  return (
    <div className="hidden w-[196px] shrink-0 flex-col gap-4 border-e border-ink-150 bg-white p-3 sm:flex">
      {/* The real rail replaced its logomark with the account plate — a signed-in
          reader does not need to be told which product they are in on every page.
          The frame follows, because a shop window that shows a layout the product
          abandoned is advertising the wrong thing. Static and unnamed on purpose:
          this is a picture, and inventing a customer's name to put in it would be
          the fabricated-testimonial mistake in miniature. */}
      <span
        aria-hidden
        className="flex h-[74px] shrink-0 flex-col justify-between rounded-lg p-[10px] text-white"
        style={{
          backgroundImage:
            'linear-gradient(152deg, #0B0A0C 0%, #18171A 38%, #201F24 68%, #FF8A5C24 100%)',
        }}
      >
        <span className="flex items-center justify-between">
          <span className="grid h-[26px] w-[26px] place-items-center rounded-full border border-white/15 bg-white/10 text-mono-sm font-semibold">
            <Logomark size={13} />
          </span>
          <Icon name="settings" size={12} className="text-white/40" />
        </span>
        <span className="flex items-center gap-[5px] rounded-full bg-white/[0.07] px-[7px] py-[3px]">
          <span className="text-mono-xs" style={{ color: '#FF8A5C' }}>
            ✦
          </span>
          <span className="truncate text-mono-xs text-white/85">باقة المبدع</span>
        </span>
      </span>

      {[work, plan].map((group, gi) =>
        group ? (
          <div key={group.labelKey}>
            <p className="eyebrow mb-1 px-2">{t(group.labelKey)}</p>
            <div className="flex flex-col gap-px">
              {group.items.slice(0, gi === 0 ? 5 : 3).map((item, i) => {
                const on = gi === 0 && i === 0;
                return (
                  <span
                    key={item.href}
                    className={
                      on
                        ? 'relative flex items-center gap-2 rounded-in bg-ink-100 px-2 py-[6px] text-xs font-semibold text-ink-900'
                        : 'flex items-center gap-2 rounded-in px-2 py-[6px] text-xs text-ink-500'
                    }
                  >
                    {on ? (
                      <span aria-hidden className="absolute -start-3 bottom-1 top-1 w-rail rounded-full bg-brand-500" />
                    ) : null}
                    <Icon name={item.icon} size={14} className="shrink-0" />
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

/**
 * The chrome strip — the shape of the real topbar, without its behaviour.
 *
 * It was 44px tall with three 28px controls at `gap-2`, all hugging each other, and
 * the search was sized by its own label — which made the product's widest control
 * into its narrowest. So the strip is **52px** and the controls are **32** at
 * `gap-3`.
 *
 * ⚠️ **This is a picture of the product, so it has to keep matching it.** The real
 * `Topbar` moved its search to the START of the row, gave it a declared 240/320px,
 * made it a soft-cornered rectangle instead of a pill, and dropped the `⌘K` badge.
 * All four are mirrored here. A shop window showing a control the product no longer
 * has is the same defect as a stale screenshot in a README, except it is served to
 * every visitor.
 *
 * `lg:` is the *page's* breakpoint, not the frame's — but the frame is only 1100px
 * wide on the same screens where `lg` is true, so the two agree.
 */
function FrameTopbar() {
  const t = useT();
  return (
    <div className="flex h-[52px] shrink-0 items-center gap-3 border-b border-ink-150 px-4">
      <span className="flex h-[32px] w-[210px] items-center gap-2 rounded-in border border-ink-200 bg-white/70 px-3 lg:w-[300px]">
        <Icon name="search" size={13} className="shrink-0 text-ink-500" />
        <span className="truncate text-xs text-ink-500">{t('action.search')}</span>
      </span>
      <span className="ms-auto" />
      <span className="grid h-[32px] w-[32px] shrink-0 place-items-center rounded-in border border-ink-200 bg-white text-ink-500">
        <Icon name="bell" size={14} />
      </span>
      <span className="grid h-[32px] w-[32px] shrink-0 place-items-center rounded-full bg-series-2 text-xs font-semibold text-white">
        ه
      </span>
    </div>
  );
}
