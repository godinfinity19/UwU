'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * Status is never carried by colour alone — every tone ships with a glyph and a
 * word. That is the accessibility rule and it also stops the UI from turning
 * into a traffic-light puzzle.
 *
 * Every badge is a capsule (the stamp, ADR-122): a status, a tag and a count are one family with one corner,
 * wherever they are drawn. A tint keeps its own line; `muted` is quiet, never dashed, since a dashed edge says
 * "not here yet" and belongs to the Soon mark alone.
 */
export type Tone = 'neutral' | 'ok' | 'warn' | 'bad' | 'info' | 'muted';

const toneClass: Record<Tone, string> = {
  neutral: 'border-ink-200 bg-white text-ink-600',
  ok: 'border-success-line bg-success-wash text-success-ink',
  warn: 'border-warning-line bg-warning-wash text-warning-ink',
  bad: 'border-critical-line bg-critical-wash text-critical-ink',
  info: 'border-info-line bg-info-wash text-info-ink',
  muted: 'border-ink-200 bg-ink-50 text-ink-600',
};

const toneIcon: Record<Tone, IconName> = {
  neutral: 'minus',
  ok: 'check',
  warn: 'alert',
  bad: 'x-circle',
  info: 'info',
  muted: 'clock',
};

export function StatusPill({
  tone = 'neutral',
  children,
  icon,
  live = false,
  className,
}: {
  tone?: Tone;
  children: ReactNode;
  icon?: IconName | false;
  /** something is on its way: the glyph is a spinner that turns (still under less motion, where the word carries it) */
  live?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-[5px] rounded-full border px-2.5 py-[3px] font-mono text-mono-sm uppercase tracking-wide',
        toneClass[tone],
        className,
      )}
    >
      {live ? (
        <Icon name="spinner" size={10} strokeWidth={2} className="animate-spin motion-reduce:animate-none" />
      ) : icon === false ? null : (
        <Icon name={icon ?? toneIcon[tone]} size={10} strokeWidth={2} />
      )}
      {children}
    </span>
  );
}

/** neutral metadata chip — counts, formats, kinds */
export function Tag({ children, className, caps = true }: { children: ReactNode; className?: string; /** brand names keep their own case */ caps?: boolean }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded-full border border-ink-150 bg-white/70 px-2 py-[2px] font-mono text-ink-600',
        caps ? 'text-mono-xs uppercase tracking-wide' : 'text-mono-lg',
        className,
      )}
    >
      {children}
    </span>
  );
}

/** the sidebar's count chip — `warn` marks a queue that is overdue, not just full */
export function CountChip({ children, tone }: { children: ReactNode; tone?: 'warn' }) {
  return (
    <span
      className={cn(
        'ms-auto shrink-0 rounded-full border px-[7px] py-[1px] font-mono text-mono-xs tabular-nums',
        tone === 'warn' ? 'border-warning-line bg-warning-wash text-warning-ink' : 'border-ink-150 bg-ink-50 text-ink-600',
      )}
    >
      {children}
    </span>
  );
}

/** delta line under a KPI — arrow + colour + word, all three */
export function Delta({
  value,
  suffix,
  tone = 'auto',
  onInk = false,
}: {
  value: number;
  suffix: string;
  tone?: 'auto' | 'flat';
  onInk?: boolean;
}) {
  const up = value > 0;
  const flat = value === 0 || tone === 'flat';
  const colour = onInk
    ? 'text-white/70'
    : flat
      ? 'text-ink-600'
      : up
        ? 'text-success-ink'
        : 'text-critical-ink';

  return (
    <span className={cn('inline-flex items-center gap-[5px] text-xs', colour)}>
      <Icon name={flat ? 'minus' : up ? 'trending-up' : 'trending-down'} size={13} strokeWidth={1.75} />
      <span className="tabular-nums">{suffix}</span>
    </span>
  );
}
