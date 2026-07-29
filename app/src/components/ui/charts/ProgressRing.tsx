'use client';

import { motion, useInView } from 'framer-motion';
import { useRef, type ReactNode } from 'react';

import { EASE } from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';

/**
 * Goal ring — one value, drawn once on scroll-in, re-drawn on period change.
 *
 * A second, recessive tick marks where the period *should* be by now, which is
 * the whole point of the card: "how much" is useless without "by when".
 */
export function ProgressRing({
  value,
  paceMark,
  size = 156,
  stroke = 13,
  tone = 'brand',
  seriesKey,
  children,
}: {
  /** 0–100 */
  value: number;
  /** 0–100 · where the pace line sits; omit to hide */
  paceMark?: number;
  size?: number;
  stroke?: number;
  tone?: 'brand' | 'ok' | 'warn';
  /** changing this replays the sweep */
  seriesKey: string;
  children?: ReactNode;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const inView = useInView(wrap, { once: true, amount: 0.6 });
  const reduce = useReduce();

  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(100, value));
  const offset = c - (c * clamped) / 100;

  const colour = tone === 'ok' ? '#0F7B52' : tone === 'warn' ? '#8A5A05' : '#D9542B';

  return (
    <div ref={wrap} className="relative mx-auto" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#E7E5E0" strokeWidth={stroke} />
        <motion.circle
          key={seriesKey}
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={colour}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={c}
          initial={reduce ? { strokeDashoffset: offset } : { strokeDashoffset: c }}
          animate={inView || reduce ? { strokeDashoffset: offset } : undefined}
          transition={{ duration: 0.62, ease: EASE }}
        />
        {paceMark !== undefined ? (
          <g transform={`rotate(${(Math.min(100, Math.max(0, paceMark)) / 100) * 360} ${size / 2} ${size / 2})`}>
            <line
              x1={size / 2 + r - stroke / 2 - 1}
              y1={size / 2}
              x2={size / 2 + r + stroke / 2 + 1}
              y2={size / 2}
              stroke="#18171A"
              strokeWidth={2}
              strokeLinecap="round"
              opacity={0.55}
            />
          </g>
        ) : null}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{children}</div>
    </div>
  );
}
