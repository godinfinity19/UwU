'use client';

import { motion } from 'framer-motion';
import { useState } from 'react';

import { cn } from '@/lib/cn';
import { T, VIEWPORT } from '@/lib/motion';
import { useLabels } from '@/lib/prefs';
import { CLIP_STATUSES, TRANSITIONS, type Actor, type ClipStatus } from '@/lib/types';
import { useReduce } from '@/components/motion/reduce';
import { Callout } from '@/components/ui/Callout';
import { Icon } from '@/components/ui/Icon';
import { StatusPill, type Tone } from '@/components/ui/Pill';

/**
 * The clip lifecycle, drawn from the same declaration the rules read.
 *
 * Why this is a surface at all: two of these transitions are the product's only
 * real safety guarantees — `published` is writable by n8n alone, and the
 * reconciler moves clips backwards only — and otherwise both live exclusively in
 * prose. A guarantee nobody can see is a guarantee nobody trusts, and the first
 * person to "tidy up" the update path deletes it without knowing.
 *
 * It renders `TRANSITIONS` directly, so the diagram cannot drift from the
 * machine. Adding a transition in `lib/types.ts` adds an arrow here.
 */

const STATUS_TONE: Record<ClipStatus, Tone> = {
  draft: 'neutral',
  approved: 'info',
  scheduled: 'warn',
  published: 'ok',
  failed: 'bad',
  rejected: 'muted',
};

const ACTOR_CLASS: Record<Actor, string> = {
  n8n: 'border-info-line bg-info-wash text-info-ink',
  owner: 'border-brand-200 bg-brand-50 text-brand-600',
  dashboard: 'border-ink-200 bg-white text-ink-600',
  reconciler: 'border-warning-line bg-warning-wash text-warning-ink',
};

export function StateMachine({ className }: { className?: string }): JSX.Element {
  const reduce = useReduce();
  const labels = useLabels();
  const [focus, setFocus] = useState<ClipStatus | null>(null);

  const edgesTouching = (status: ClipStatus) =>
    TRANSITIONS.filter((edge) => edge.from === status || edge.to === status);

  return (
    <div className={cn('flex flex-col gap-5', className)}>
      {/* the states, as a row you can point at — pressing one dims every
          transition it is not part of, which is the whole interaction */}
      <div className="flex flex-wrap gap-2">
        {CLIP_STATUSES.map((status) => {
          const on = focus === status;
          const orphan = edgesTouching(status).length === 0;
          return (
            <button
              key={status}
              type="button"
              onClick={() => setFocus(on ? null : status)}
              aria-pressed={on}
              className={cn(
                'rounded-full border p-1 transition-[transform,box-shadow] duration-150 ease-brand',
                on ? 'border-ink-900 shadow-hair' : 'border-transparent hover:-translate-y-hair',
              )}
            >
              <StatusPill tone={STATUS_TONE[status]}>{labels.status(status)}</StatusPill>
              {orphan ? <span className="ms-1 font-mono text-mono-sm text-ink-400">no transition</span> : null}
            </button>
          );
        })}
      </div>

      <ol className="flex flex-col gap-2">
        {TRANSITIONS.map((edge, i) => {
          const dim = focus !== null && edge.from !== focus && edge.to !== focus;
          return (
            <motion.li
              key={`${edge.from}-${edge.to}-${edge.by}`}
              initial={reduce ? false : { opacity: 0, y: 8 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={VIEWPORT}
              transition={{ ...T.med, delay: Math.min(i * 0.03, 0.2) }}
              className={cn(
                'flex flex-col gap-2 rounded-lg border p-3 transition-opacity duration-240 ease-brand sm:flex-row sm:items-center',
                edge.guarded ? 'border-ink-200 bg-white' : 'border-ink-150 bg-ink-50',
                dim && 'opacity-30',
              )}
            >
              <div className="flex shrink-0 items-center gap-2">
                {edge.from === 'none' ? (
                  <span className="rounded-sm border border-dashed border-ink-300 px-2 py-[3px] font-mono text-mono-sm text-ink-500">
                    initial
                  </span>
                ) : (
                  <StatusPill tone={STATUS_TONE[edge.from]}>{labels.status(edge.from)}</StatusPill>
                )}
                {/* an arrow is a physical glyph, so it is rotated for the reading
                    direction rather than swapped for a different icon */}
                <Icon name="arrow-left" size={13} className="shrink-0 rotate-180 text-ink-400 rtl:rotate-0" />
                <StatusPill tone={STATUS_TONE[edge.to]}>{labels.status(edge.to)}</StatusPill>
              </div>

              <p className="min-w-0 flex-1 text-xs leading-relaxed text-ink-700">{edge.rule}</p>

              <div className="flex shrink-0 items-center gap-[6px]">
                {edge.guarded ? (
                  <span
                    title="Update requires matching current state"
                    className="grid h-6 w-6 place-items-center rounded-sm border border-ink-200 bg-white text-ink-600"
                  >
                    <Icon name="lock" size={11} />
                  </span>
                ) : null}
                <span className={cn('rounded-sm border px-2 py-[3px] font-mono text-mono-sm tracking-wide', ACTOR_CLASS[edge.by])}>
                  {labels.actor(edge.by)}
                </span>
              </div>
            </motion.li>
          );
        })}
      </ol>

      <Callout tone="info" icon="lock">
        The lock icon indicates a <strong className="font-semibold">guarded transition</strong>: the update query
        includes the expected current state in its predicate (<code className="ltr-num font-mono">setClipStatusIfCurrent</code>),
        so a concurrent second click sees the state has already changed and is rejected. This atomic check — not a
        disabled button — prevents double publishing.
      </Callout>

      {/*
        The one place the declaration above is narrower than the running code: the
        publish modal opens the gate from `draft` as well as `approved`. Rendering
        the diagram without saying so would teach the reader a guarantee this
        codebase does not make — which is worse than drawing nothing.
      */}
      <Callout tone="warn" icon="alert">
        Active exception not drawn above: the publish modal also opens the gate from &ldquo;Draft&rdquo; when direct
        publishing is enabled, not only from &ldquo;Approved&rdquo;. Duplicate prevention there is enforced per
        (clip, platform) pair rather than by clip status alone.
      </Callout>
    </div>
  );
}
