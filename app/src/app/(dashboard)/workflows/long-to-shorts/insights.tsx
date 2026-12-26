'use client';

import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';

import { cn } from '@/lib/cn';
import { group, pct, shortDate } from '@/lib/format';
import { nowInstant } from '@/lib/now';
import { useLocale, useT } from '@/lib/prefs';
import type { PublishedByRun } from '@/lib/publishing/published';
import { useWorkspace } from '@/lib/workspace/provider';
import type { WorkflowRun } from '@/lib/workspace/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { PlatformLogo, platformNameOf } from '@/components/ui/PlatformLogo';

import { insightsOf, scaleTopOf, type InsightDay, type Insights as InsightsData, type PlatformReach } from './insights-model';

/**
 * ── Insights: the last thirty days as a chart, and where the clips went (ADR-148) ──
 *
 * The owner's word of 2026-12-04: no row of figure cards over History, a chart in a place of its own. One card holds
 * the span's totals as the chart's legend (made, failed, the share made), and a bar for each day, made and failed
 * stacked, with what a day holds under the pointer; the same days read as a table on demand, which is also what a
 * screen reader is offered. Beside it, the platforms the span's videos reached, each as a bar of how many.
 */
export function Insights({ library, published }: { library: readonly WorkflowRun[]; published: PublishedByRun | null }) {
  const t = useT();
  // the videos are found through their installs: either read missing may leave this empty though videos were made
  const { installsUnread, runsUnread } = useWorkspace();
  const unread = library.length === 0 && (installsUnread || runsUnread);
  const data = useMemo(() => insightsOf(library, published, nowInstant()), [library, published]);
  const [asTable, setAsTable] = useState(false);
  const finished = data.made + data.failed;

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-3 lg:gap-6">
      <Card flush className="lg:col-span-2">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-900/[0.07] px-5 py-3">
          <h2 className="text-card font-semibold">{t('lts.insights.title')}</h2>
          {finished > 0 ? (
            <Button size="sm" variant="paper" icon={asTable ? 'activity' : 'rows'} onClick={() => setAsTable((shown) => !shown)}>
              {t(asTable ? 'lts.insights.asChart' : 'lts.insights.asTable')}
            </Button>
          ) : null}
        </div>
        {finished === 0 ? (
          <div className="flex flex-col items-center gap-3 px-5 py-12 text-center">
            <span aria-hidden className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-600">
              <Icon name="trending-up" size={20} />
            </span>
            <p className="max-w-sm text-body text-ink-600">{t(unread ? 'state.incomplete.title' : 'lts.insights.none')}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-4 px-5 pb-5 pt-4">
            <Totals made={data.made} failed={data.failed} />
            {asTable ? <DayTable days={data.days} /> : <DayChart days={data.days} peak={data.peak} made={data.made} failed={data.failed} />}
          </div>
        )}
      </Card>
      <Card flush>
        <div className="border-b border-ink-900/[0.07] px-5 py-3">
          <h2 className="text-card font-semibold">{t('lts.insights.where')}</h2>
        </div>
        {unread ? (
          <p className="px-5 py-10 text-center text-body text-ink-600">{t('state.incomplete.title')}</p>
        ) : (
          <Reach platforms={data.platforms} made={data.made} />
        )}
      </Card>
    </div>
  );
}

/** The span's totals, written as the chart's legend: each outcome's mark beside its word and its figure. */
function Totals({ made, failed }: { made: number; failed: number }) {
  const t = useT();
  const locale = useLocale();
  return (
    <dl className="flex flex-wrap gap-x-8 gap-y-3">
      <Total mark="bg-chart-made" label={t('lts.insights.made')} value={group(made, locale)} />
      <Total mark="bg-chart-failed" label={t('lts.insights.failed')} value={group(failed, locale)} />
      <Total label={t('lts.insights.rate')} value={pct((made / (made + failed)) * 100)} />
    </dl>
  );
}

function Total({ mark, label, value }: { mark?: string; label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="inline-flex items-center gap-1.5 text-xs text-ink-600">
        {mark ? <span aria-hidden className={cn('size-2.5 shrink-0 rounded-sm', mark)} /> : null}
        {label}
      </dt>
      <dd className="ltr-num tnum text-tile font-semibold text-ink-900">{value}</dd>
    </div>
  );
}

/** The chart's height, its scale's column, the room under the baseline for the days, and over the tallest bar. */
const CHART = { height: 208, axis: 30, under: 22, over: 10, edge: 4 } as const;
/** The surface left between a bar's two outcomes, and the radius of a bar's free end (the dataviz marks). */
const GAP = 2;
const END = 4;
/** Every how many days a day is named under the baseline, counted back from today. */
const NAME_EVERY = 7;

/** An element's width as it is drawn, kept as it changes: the chart is measured, never scaled, so its words stay crisp. */
function useWidth(box: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = box.current;
    if (!element) return undefined;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry?.contentRect.width ?? 0)));
    observer.observe(element);
    return () => observer.disconnect();
  }, [box]);
  return width;
}

/** A bar's outline from its baseline up, its top's two corners rounded when it is the end that stands free. */
function barPath(x: number, top: number, width: number, bottom: number, rounded: boolean): string {
  const r = rounded ? Math.min(END, width / 2, bottom - top) : 0;
  if (r <= 0) return `M${x},${bottom}V${top}H${x + width}V${bottom}Z`;
  return `M${x},${bottom}V${top + r}A${r},${r} 0 0 1 ${x + r},${top}H${x + width - r}A${r},${r} 0 0 1 ${x + width},${top + r}V${bottom}Z`;
}

/** A day key as a calendar date the formatters read in the owner's timezone: noon of that day can fall on no other. */
const dayIso = (key: string): string => `${key}T12:00:00Z`;

/**
 * The days as stacked bars, made under failed with the surface between them, oldest at the reading's start (on the
 * right in Arabic). The scale is a few quiet lines; a day under the pointer is lit and says what it holds.
 */
function DayChart({ days, peak, made, failed }: { days: readonly InsightDay[]; peak: number; made: number; failed: number }) {
  const t = useT();
  const locale = useLocale();
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [lit, setLit] = useState<number | null>(null);
  const rtl = locale === 'ar';

  const top = scaleTopOf(peak);
  const plotTop = CHART.over;
  const plotBottom = CHART.height - CHART.under;
  const plotHeight = plotBottom - plotTop;
  const start = rtl ? CHART.edge : CHART.axis;
  const end = width - (rtl ? CHART.axis : CHART.edge);
  const step = (end - start) / days.length;
  const barWidth = Math.max(3, Math.min(18, step * 0.62));
  const columnAt = (i: number): number => (rtl ? end - (i + 1) * step : start + i * step);
  const yOf = (value: number): number => plotBottom - (value / top) * plotHeight;
  const heightOf = (value: number): number => (value > 0 ? Math.max(2, (value / top) * plotHeight) : 0);
  const ticks = [...new Set([0, Math.round(top / 2), top])];

  const bars = days.map((day, i) => {
    const x = columnAt(i) + (step - barWidth) / 2;
    const madeTop = plotBottom - heightOf(day.made);
    const failedBottom = day.made > 0 ? madeTop - GAP : plotBottom;
    const failedTop = failedBottom - heightOf(day.failed);
    return { day, i, x, madeTop, failedBottom, failedTop };
  });
  const shown = lit === null ? null : (bars[lit] ?? null);

  return (
    <div ref={box} className="relative" style={{ height: CHART.height }}>
      {width > 0 ? (
        <svg
          width={width}
          height={CHART.height}
          role="img"
          aria-label={t('lts.insights.chart', { made: group(made, locale), failed: group(failed, locale) })}
          className="block overflow-visible"
          onPointerLeave={() => setLit(null)}
        >
          {ticks.map((value) => (
            <g key={value}>
              <line x1={start} x2={end} y1={yOf(value)} y2={yOf(value)} className={value === 0 ? 'stroke-ink-900/20' : 'stroke-ink-900/[0.07]'} strokeWidth={1} />
              {/* an SVG word takes its colour from `color` through `fill-current`, as HTML words do: the UI gate erases words by their colour, and a fill of its own would stay in the photograph it measures */}
              <text
                x={rtl ? end + 8 : start - 8}
                y={yOf(value)}
                textAnchor={rtl ? 'start' : 'end'}
                dominantBaseline="middle"
                className="fill-current font-mono text-mono-xs text-ink-600"
              >
                {group(value, locale)}
              </text>
            </g>
          ))}
          {shown ? <rect x={columnAt(shown.i) + 1} y={plotTop} width={Math.max(0, step - 2)} height={plotHeight} rx={4} className="fill-ink-900/[0.05]" /> : null}
          {bars.map(({ day, i, x, madeTop, failedBottom, failedTop }) => (
            <g key={day.key}>
              {day.made > 0 ? <path d={barPath(x, madeTop, barWidth, plotBottom, day.failed === 0)} className="fill-chart-made" /> : null}
              {day.failed > 0 ? <path d={barPath(x, failedTop, barWidth, failedBottom, true)} className="fill-chart-failed" /> : null}
              {(days.length - 1 - i) % NAME_EVERY === 0 ? (
                <text x={columnAt(i) + step / 2} y={CHART.height - 6} textAnchor="middle" className="fill-current text-xs text-ink-600">
                  {shortDate(dayIso(day.key), locale)}
                </text>
              ) : null}
            </g>
          ))}
          {/* each day's column answers the pointer across its whole height, wider than its bar */}
          {bars.map(({ day, i }) => (
            <rect key={`hit-${day.key}`} x={columnAt(i)} y={plotTop} width={Math.max(0, step)} height={plotHeight} fill="transparent" onPointerEnter={() => setLit(i)} />
          ))}
        </svg>
      ) : null}
      {shown ? <DayTip day={shown.day} x={columnAt(shown.i) + step / 2} y={shown.day.failed > 0 ? shown.failedTop : shown.madeTop} width={width} /> : null}
    </div>
  );
}

/** What a lit day holds, over its bar and kept inside the chart. Heard nowhere: the table says the same in words. */
function DayTip({ day, x, y, width }: { day: InsightDay; x: number; y: number; width: number }) {
  const t = useT();
  const locale = useLocale();
  const half = 64;
  const left = Math.min(Math.max(x, half), Math.max(half, width - half));
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute z-10 flex w-32 -translate-x-1/2 -translate-y-full flex-col gap-1 rounded-md bg-ink-900 px-2.5 py-2 text-xs text-white shadow-product"
      style={{ left, top: Math.max(0, y - 8) }}
    >
      <span className="font-semibold">{shortDate(dayIso(day.key), locale)}</span>
      <TipLine mark="bg-chart-made" label={t('lts.insights.made')} value={group(day.made, locale)} />
      <TipLine mark="bg-chart-failed" label={t('lts.insights.failed')} value={group(day.failed, locale)} />
    </div>
  );
}

function TipLine({ mark, label, value }: { mark: string; label: string; value: string }) {
  return (
    <span className="flex items-center justify-between gap-4">
      <span className="inline-flex items-center gap-1.5 text-white/80">
        <span className={cn('size-2 shrink-0 rounded-sm', mark)} />
        {label}
      </span>
      <span className="ltr-num tnum font-semibold">{value}</span>
    </span>
  );
}

/** The days a video ended on, newest first, as a table: the chart's words, and a screen reader's way through it. */
function DayTable({ days }: { days: readonly InsightDay[] }) {
  const t = useT();
  const locale = useLocale();
  const rows = days.filter((day) => day.made + day.failed > 0).reverse();
  return (
    <div className="max-h-80 overflow-auto rounded-in border border-ink-150">
      <table className="w-full text-body">
        <caption className="sr-only">{t('lts.insights.table')}</caption>
        <thead className="sticky top-0 bg-paper">
          <tr className="text-xs text-ink-600">
            <th scope="col" className="w-full max-w-0 px-3 py-2 text-start font-medium">
              {t('lts.insights.date')}
            </th>
            <th scope="col" className="whitespace-nowrap px-3 py-2 text-end font-medium">
              {t('lts.insights.made')}
            </th>
            <th scope="col" className="whitespace-nowrap px-3 py-2 text-end font-medium">
              {t('lts.insights.failed')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((day) => (
            <tr key={day.key} className="border-t border-ink-150">
              <th scope="row" className="px-3 py-2 text-start font-normal text-ink-800">
                {shortDate(dayIso(day.key), locale)}
              </th>
              <td className="ltr-num tnum px-3 py-2 text-end text-ink-900">{group(day.made, locale)}</td>
              <td className="ltr-num tnum px-3 py-2 text-end text-ink-900">{group(day.failed, locale)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The platforms the span's videos reached, most first: each as its logo, its name, how many videos, and a bar of
 * that share of the videos made. A platform none reached is left out; nothing read is said, never drawn as zero.
 */
function Reach({ platforms, made }: { platforms: readonly PlatformReach[] | null; made: number }) {
  const t = useT();
  if (platforms === null || platforms.length === 0) {
    return (
      <p className="px-5 py-10 text-center text-body text-ink-600">{t(platforms === null ? 'lts.insights.where.unread' : 'lts.insights.where.none')}</p>
    );
  }
  return (
    <ul className="flex flex-col gap-4 px-5 py-4">
      {platforms.map(({ platform, videos }) => (
        <li key={platform} className="flex items-center gap-3">
          <PlatformLogo id={platform} box="size-8 shrink-0 rounded-full outline outline-1 -outline-offset-1 outline-black/10" />
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-3">
              <span className="truncate text-body font-medium text-ink-900">{platformNameOf(platform)}</span>
              <span className="whitespace-nowrap text-xs text-ink-600">{t('lts.insights.videos', { n: videos })}</span>
            </div>
            <span aria-hidden className="block h-1.5 overflow-clip rounded-full bg-ink-100">
              <span className="block h-full rounded-full bg-brand-mark" style={{ width: `${Math.min(100, (videos / Math.max(made, 1)) * 100)}%` }} />
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}
