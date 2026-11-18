'use client';

import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * ROADMAP §6 — loading and empty, as primitives so no card improvises.
 *
 *  Loading  the geometry of the finished content. Never a spinner parked in the
 *           middle of a card: that tells the user nothing about what is
 *           arriving and makes the layout jump when it does.
 *  Empty    one sentence of guidance + exactly one action. Never a bare zero.
 *
 * The error, partial-data and skeleton primitives that sat here had no caller
 * left after the broker rewrite and carried English-only copy; they were
 * removed (2026-10-23). A failure is said by the component that knows its
 * cause — what the server answered, in a `Callout`.
 */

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
        'flex flex-1 flex-col items-start justify-center gap-3 rounded-in border border-dashed border-ink-200 bg-ink-50/60',
        compact ? 'p-4' : 'p-5',
      )}
    >
      <span className="grid h-8 w-8 place-items-center rounded-md border border-ink-150 bg-white text-ink-600">
        <Icon name={icon} size={16} />
      </span>
      <div>
        <p className="text-body font-semibold text-ink-900">{headline}</p>
        {body ? <p className="mt-1 max-w-[38ch] text-xs leading-relaxed text-ink-600">{body}</p> : null}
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
