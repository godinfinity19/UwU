'use client';

import { motion, useInView } from 'framer-motion';
import { useId, useRef, type RefObject } from 'react';

import { cn } from '@/lib/cn';
import { group } from '@/lib/format';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';

/**
 * One series over N buckets. No legend (the card title names the series), no
 * gridlines, one direct label on the peak — everything else is noise at this
 * size. The path draws itself once when the card scrolls in.
 *
 * `pointLabels` exists because the component does not own its bucket width and
 * must not guess it. The hover readout used to print a hard-coded `Nw ago`,
 * which was left over from the original twelve-week caller: every current caller
 * passes fourteen *days*, so the readout claimed "14w ago" — three months — for
 * a bucket that was thirteen days old, and it was off by one on top of that
 * (`length - i` rather than `length - 1 - i`). A caller that knows what each
 * bucket means passes the labels; one that doesn't gets the value alone, which
 * is always true.
 *
 * ## ⚠️ Why the markers are HTML and not `<circle>`
 *
 * The plot is `preserveAspectRatio="none"`, which is correct for the *path* — a
 * sparkline is supposed to stretch to whatever width the card gives it. But it
 * distorts **every** shape in the SVG by the same factor, and in a 740px-wide
 * card a 240-unit viewBox is stretched ~3×: the value dots rendered as visibly
 * squashed ellipses and the "peak" mark looked like a smear. The path keeps the
 * stretch (its whole job is to fill), and anything that must stay round is a
 * positioned HTML element outside the SVG. `vectorEffect="non-scaling-stroke"`
 * solves this for strokes only — it has no effect on a filled circle.
 *
 * A zero baseline is drawn whenever the series touches zero, because without it
 * "no posts for eleven days" and "a low but steady eleven days" draw the same
 * flat line in different places, and neither reads as a value.
 */
export function Sparkline({
  values,
  hoverIndex = null,
  onInk = false,
  height = 40,
  containerRef,
  label,
  pointLabels,
  baseline = false,
  accent,
}: {
  values: number[];
  hoverIndex?: number | null;
  onInk?: boolean;
  height?: number;
  containerRef?: RefObject<HTMLDivElement>;
  label: string;
  /** one label per value, in the same order — e.g. the day each bucket covers */
  pointLabels?: string[];
  /** draw the zero line, so a flat run reads as zero rather than as "no data" */
  baseline?: boolean;
  /**
   * Override the line's colour.
   *
   * Persimmon is the default because on most surfaces this sparkline IS the
   * card's one highlight. Analytics is the exception and passes the blue slot:
   * that page is nothing but measurement, and a measurement page painted in the
   * action colour teaches the reader that the action colour means nothing.
   * A hex from `SERIES_HEX`, never an invented one.
   */
  accent?: string;
}) {
  const { locale } = usePrefs();
  const uid = useId().replace(/[:]/g, '');
  const localRef = useRef<HTMLDivElement>(null);
  const wrapRef = containerRef ?? localRef;
  const inView = useInView(wrapRef, { once: true, amount: 0.5 });
  const reduce = useReduce();

  const W = 240;
  const H = 64;
  const PAD_Y = 8;

  const max = Math.max(...values, 1);
  const min = Math.min(...values, 0);
  const span = Math.max(1, max - min);

  const pts = values.map((v, i) => {
    const x = values.length === 1 ? W / 2 : (i / (values.length - 1)) * W;
    const y = H - PAD_Y - ((v - min) / span) * (H - PAD_Y * 2);
    return { x, y, v };
  });

  const line = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const area = `${line} L${W},${H} L0,${H} Z`;

  const peakIndex = values.reduce((best, v, i) => (v > (values[best] as number) ? i : best), 0);
  const active = hoverIndex ?? null;
  const marked = active ?? values.length - 1;
  const markPt = pts[marked];
  const peakPt = pts[peakIndex];

  /* `33` is 20% alpha as an 8-digit hex — one source for the line and its wash,
     so an `accent` can never colour the stroke and leave the fill persimmon. */
  const base = accent ?? '#D9542B';
  const stroke = onInk ? 'rgba(255,255,255,0.92)' : base;
  const fillTop = onInk ? 'rgba(255,255,255,0.22)' : `${base}33`;
  const dotFill = onInk ? '#FF8A5C' : base;

  return (
    <div ref={wrapRef} className="pointer-events-none relative w-full" style={{ height }}>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="none"
        className="block h-full w-full overflow-visible"
        role="img"
        aria-label={label}
      >
        <defs>
          <linearGradient id={`sg-${uid}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={fillTop} />
            <stop offset="100%" stopColor="transparent" />
          </linearGradient>
        </defs>

        <motion.path
          d={area}
          fill={`url(#sg-${uid})`}
          initial={reduce ? { opacity: 1 } : { opacity: 0 }}
          animate={inView ? { opacity: 1 } : undefined}
          transition={{ duration: 0.42, ease: EASE, delay: 0.18 }}
        />
        <motion.path
          d={line}
          fill="none"
          stroke={stroke}
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          initial={reduce ? { pathLength: 1 } : { pathLength: 0 }}
          animate={inView ? { pathLength: 1 } : undefined}
          transition={{ duration: 0.62, ease: EASE }}
        />

        {/* The zero line. A stroke, so `non-scaling-stroke` keeps it 1px however
            far the viewBox is stretched. */}
        {baseline && min <= 0 ? (
          <line
            x1={0}
            y1={H - PAD_Y}
            x2={W}
            y2={H - PAD_Y}
            stroke={onInk ? 'rgba(255,255,255,0.16)' : 'rgba(24,23,26,0.10)'}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}

        {/* the hover crosshair — also a stroke, also unaffected by the stretch */}
        {markPt && active !== null ? (
          <line
            x1={markPt.x}
            y1={0}
            x2={markPt.x}
            y2={H}
            stroke={onInk ? 'rgba(255,255,255,0.28)' : 'rgba(24,23,26,0.16)'}
            strokeWidth={1}
            vectorEffect="non-scaling-stroke"
          />
        ) : null}
      </svg>

      {/* ── the markers, in HTML ─────────────────────────────────────────────
          Positioned by percentage over the same box the SVG fills, so they land
          exactly on the path while staying perfectly round. See the note in the
          header for why they cannot be `<circle>`. */}
      {peakPt && peakIndex !== marked ? (
        <span
          aria-hidden
          className="absolute h-[5px] w-[5px] -translate-x-1/2 -translate-y-1/2 rounded-full opacity-60"
          style={{ left: `${(peakPt.x / W) * 100}%`, top: `${(peakPt.y / H) * 100}%`, background: stroke }}
        />
      ) : null}

      {markPt ? (
        <motion.span
          aria-hidden
          className={cn(
            'absolute h-[11px] w-[11px] -translate-x-1/2 -translate-y-1/2 rounded-full ring-[3px]',
            onInk ? 'ring-ink-850' : 'ring-white',
          )}
          style={{
            left: `${(markPt.x / W) * 100}%`,
            top: `${(markPt.y / H) * 100}%`,
            background: dotFill,
          }}
          initial={reduce ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.4 }}
          animate={inView ? { opacity: 1, scale: 1 } : undefined}
          transition={{ duration: 0.24, ease: EASE, delay: 0.5 }}
        />
      ) : null}

      {/* ── the hover readout ────────────────────────────────────────────────
          Three defects, all in the positioning, all of which read as one thing
          to somebody using it: the tooltip landed on top of the card's own
          heading and its numbers ran into them.

          It was pinned to `-top-1` with `-translate-y-full`, which places it
          ENTIRELY ABOVE the chart box — i.e. outside its own container, over
          whatever the card happens to have there, which is the title. It also
          escaped sideways: at the first and last bucket a centred label hangs
          half its width past the edge. And `z-10` competes with every other
          `z-10` on the page rather than clearing them.

          Now it follows the point and stays INSIDE: it flips to the other side
          when the point sits high, so it never covers the line it is describing;
          `left` is clamped so the ends cannot overhang; and it carries a real
          floating surface — opaque fill, a hairline in its own tone and the
          product's overlay shadow — because a layer that floats over data has to
          be visibly a different layer, not text sharing the same plane. */}
      {active !== null && markPt ? (
        <span
          className={cn(
            'absolute z-30 -translate-x-1/2 whitespace-nowrap rounded-in px-2.5 py-1 font-mono text-mono-sm tabular-nums shadow-pop ring-1',
            markPt.y < H / 2 ? 'translate-y-[10px]' : '-translate-y-[calc(100%+10px)]',
            onInk ? 'bg-white text-ink-900 ring-ink-150' : 'bg-ink-900 text-white ring-white/15',
          )}
          style={{
            left: `${Math.min(88, Math.max(12, (markPt.x / W) * 100))}%`,
            top: `${(markPt.y / H) * 100}%`,
          }}
        >
          {pointLabels?.[active]
            ? `${pointLabels[active]} · ${group(markPt.v, locale)}`
            : group(markPt.v, locale)}
        </span>
      ) : null}
    </div>
  );
}
