'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * ROADMAP §6 — the four states, as primitives so no card improvises.
 *
 *  Loading  skeleton with the geometry of the finished content. Never a spinner
 *           parked in the middle of a card: that tells the user nothing about
 *           what is arriving and makes the layout jump when it does.
 *  Empty    one sentence of guidance + exactly one action. Never a bare zero.
 *  Error    the cause in plain words + retry. If it blocks shipping, the hero
 *           has already been told (R1) so the user cannot miss it.
 *  Partial  render everything that did arrive and label the hole.
 */

/* ── skeleton primitives ───────────────────────────────────────────────── */

export function SkelLine({ w = '100%', h = 7, className }: { w?: string | number; h?: number; className?: string }) {
  return (
    <span
      aria-hidden
      style={{ width: typeof w === 'number' ? `${w}px` : w, height: h }}
      className={cn('skeleton block rounded-xs', className)}
    />
  );
}

export function SkelBlock({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <span aria-hidden style={style} className={cn('skeleton block rounded-lg', className)} />;
}

export function SkelCircle({ size = 34 }: { size?: number }) {
  return <span aria-hidden style={{ width: size, height: size }} className="skeleton block shrink-0 rounded-full" />;
}

/** wraps a card body while loading, and hides it from assistive tech */
export function Loading({ children, label }: { children: ReactNode; label: string }) {
  return (
    <div className="flex flex-1 flex-col gap-3" role="status" aria-live="polite" aria-label={`${label} — loading`}>
      {children}
    </div>
  );
}

/* ── empty ─────────────────────────────────────────────────────────────── */

export function Empty({
  icon = 'spark',
  headline,
  body,
  action,
  compact = false,
}: {
  icon?: IconName;
  headline: string;
  body?: string;
  action?: { label: string; href?: string; onClick?: () => void };
  compact?: boolean;
}) {
  return (
    <div
      className={cn(
        'flex flex-1 flex-col items-start justify-center gap-3 rounded-lg border border-dashed border-ink-200 bg-ink-50/60',
        compact ? 'p-4' : 'p-5',
      )}
    >
      <span className="grid h-8 w-8 place-items-center rounded-in border border-ink-200 bg-white text-ink-500">
        <Icon name={icon} size={16} />
      </span>
      <div>
        <p className="text-body font-semibold text-ink-900">{headline}</p>
        {body ? <p className="mt-1 max-w-[38ch] text-xs leading-relaxed text-ink-500">{body}</p> : null}
      </div>
      {action ? (
        action.href ? (
          <ButtonLink href={action.href} size="sm" variant="solid" iconAfter="arrow-right" className="relative z-10">
            {action.label}
          </ButtonLink>
        ) : (
          <Button size="sm" variant="solid" iconAfter="arrow-right" onClick={action.onClick} className="relative z-10">
            {action.label}
          </Button>
        )
      ) : null}
    </div>
  );
}

/* ── error ─────────────────────────────────────────────────────────────── */

export function ErrorState({
  headline = 'Could not load this',
  cause,
  onRetry,
  escalated = false,
}: {
  headline?: string;
  cause: string;
  onRetry: () => void;
  /** true when the failure also blocks publishing, so it went to the hero (R1) */
  escalated?: boolean;
}) {
  return (
    <div
      role="alert"
      className="flex flex-1 flex-col items-start justify-center gap-3 rounded-lg border border-critical-line bg-critical-wash/70 p-4"
    >
      <span className="grid h-8 w-8 place-items-center rounded-in border border-critical-line bg-white text-critical-ink">
        <Icon name="alert" size={16} />
      </span>
      <div>
        <p className="text-body font-semibold text-ink-900">{headline}</p>
        <p className="mt-1 max-w-[40ch] font-mono text-mono-lg leading-relaxed text-critical-ink">{cause}</p>
      </div>
      <div className="relative z-10 flex flex-wrap items-center gap-2">
        <Button size="sm" variant="outline" icon="refresh" onClick={onRetry}>
          Try again
        </Button>
        {escalated ? (
          <span className="font-mono text-mono-sm uppercase tracking-caps text-ink-500">
            Also reported in the hero
          </span>
        ) : null}
      </div>
    </div>
  );
}

/* ── partial ───────────────────────────────────────────────────────────── */

export function PartialNotice({
  what,
  href,
  cta = 'Details',
  onInk = false,
}: {
  what: string;
  href?: string;
  cta?: string;
  onInk?: boolean;
}) {
  return (
    <div
      className={cn(
        'mt-3 flex items-center gap-2 rounded-in border px-3 py-2',
        onInk ? 'border-white/20 bg-white/10' : 'border-warning-line bg-warning-wash/70',
      )}
    >
      <Icon name="info" size={13} className={cn('shrink-0', onInk ? 'text-warning-lift' : 'text-warning-ink')} />
      <p className={cn('min-w-0 flex-1 text-xs leading-snug', onInk ? 'text-white/80' : 'text-warning-ink')}>
        {what}
      </p>
      {href ? (
        <ButtonLink
          href={href}
          size="xs"
          variant="ghost"
          className={cn('relative z-10 shrink-0', onInk ? 'text-white' : 'text-warning-ink')}
        >
          {cta}
        </ButtonLink>
      ) : null}
    </div>
  );
}

/** a single missing item inside an otherwise fine list */
export function MissingRow({ label }: { label: string }) {
  return (
    <div className="flex items-center gap-2 py-2 opacity-70">
      <span className="grid h-[22px] w-[22px] place-items-center rounded-sm border border-dashed border-ink-300 text-ink-500">
        <Icon name="minus" size={11} />
      </span>
      <span className="font-mono text-mono-sm uppercase tracking-wide text-ink-500">{label}</span>
    </div>
  );
}
