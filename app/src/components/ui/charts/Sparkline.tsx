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
 */
export function Sparkline({
  values,
  hoverIndex = null,
  onInk = false,
  height = 40,
  containerRef,
  label,
  pointLabels,
}: {
  values: number[];
  hoverIndex?: number | null;
  onInk?: boolean;
  height?: number;
  containerRef?: RefObject<HTMLDivElement>;
  label: string;
  /** one label per value, in the same order — e.g. the day each bucket covers */
  pointLabels?: string[];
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

  const stroke = onInk ? 'rgba(255,255,255,0.92)' : '#D9542B';
  const fillTop = onInk ? 'rgba(255,255,255,0.22)' : 'rgba(217,84,43,0.20)';
  const dotFill = onInk ? '#FF8A5C' : '#D9542B';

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

        {/* peak, direct-labelled — the only annotation on the plot */}
        {peakPt && peakIndex !== marked ? (
          <circle cx={peakPt.x} cy={peakPt.y} r={2.5} fill={stroke} opacity={0.55} vectorEffect="non-scaling-stroke" />
        ) : null}

        {markPt ? (
          <motion.g
            initial={reduce ? { opacity: 1 } : { opacity: 0 }}
            animate={inView ? { opacity: 1 } : undefined}
            transition={{ duration: 0.24, ease: EASE, delay: 0.5 }}
          >
            {active !== null ? (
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
            <circle cx={markPt.x} cy={markPt.y} r={4.5} fill={onInk ? '#201F24' : '#FFFFFF'} />
            <circle cx={markPt.x} cy={markPt.y} r={2.75} fill={dotFill} />
          </motion.g>
        ) : null}
      </svg>

      {/* hover readout — absolutely positioned, never reflows the card */}
      {active !== null && markPt ? (
        <span
          className={cn(
            'absolute -top-1 z-10 -translate-x-1/2 -translate-y-full whitespace-nowrap rounded-sm px-2 py-1 font-mono text-mono-sm tabular-nums shadow-hair',
            onInk ? 'bg-white text-ink-900' : 'bg-ink-900 text-white',
          )}
          style={{ left: `${(markPt.x / W) * 100}%` }}
        >
          {pointLabels?.[active]
            ? `${pointLabels[active]} · ${group(markPt.v, locale)}`
            : group(markPt.v, locale)}
        </span>
      ) : null}
    </div>
  );
}
