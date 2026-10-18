'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import { since } from '@/lib/format';
import { usePrefs, useT, useLabels } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  The notification island — one object in the header that morphs.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * It REPLACES the floating bottom capsule and the header's separate bell. Two
 * surfaces telling one story is two places to look and two chances to miss the
 * thing that matters, so there is now exactly one.
 *
 * ## Why a morph and not a dropdown
 *
 * A dropdown *appears*: a new box arrives over the page and the trigger stays
 * behind, so the eye has to find the relationship between them. This expands —
 * the same element grows from a chip to a panel — which is the idea behind
 * Apple's Dynamic Island: the resting state and the open state are one object,
 * so nothing has to be re-located when it opens.
 *
 * That is a single `motion.div` carrying `layout`. The contents swap inside it
 * while framer-motion animates the box, and `overflow: hidden` clips the
 * exchange — the clip is not a detail, it is what makes the growth read as one
 * surface stretching rather than two panels crossfading.
 *
 * ## The material
 *
 * White, and **borderless by instruction**. That removes the usual way a light
 * panel states its edge, so the separation is carried entirely by the shadow —
 * and the three-layer shadow measured off the reference component is finally
 * being used the way it was designed, since it was authored for a light page in
 * the first place.
 *
 * The corners are the product's ordinary radii (`in` at rest, `card` open), not
 * a pill: a capsule reads as a *button*, and this is a surface.
 *
 * ## The one thing ours does that a static notification component cannot
 *
 * It lists **derived state**: alerts from `deriveAlerts`, live runs, and failed
 * runs — the same values the hero and the activity view already read. Nothing
 * here is authored, so nothing here can be out of date.
 */

/* Apple's island is springy, not eased — it overshoots very slightly and
   settles. Damped harder than a toy spring so a header element never wobbles. */
const ISLAND_SPRING = { type: 'spring', stiffness: 380, damping: 30, mass: 0.9 } as const;

/** what the island is announcing at rest, in priority order */
type IslandState = 'failed' | 'busy' | 'attention' | 'calm';

const STATE_ICON: Record<IslandState, string> = {
  failed: 'x-circle',
  busy: 'automations',
  attention: 'bell',
  calm: 'check',
};

/** on white, every accent moves to its AA-safe `ink` step — the `lift` tones are
    for dark surfaces and drop to ~3:1 here */
const STATE_TONE: Record<IslandState, string> = {
  failed: 'text-critical-ink',
  busy: 'text-brand-600',
  attention: 'text-warning-ink',
  calm: 'text-success-ink',
};

export function NotificationIsland() {
  const { view, activityOpen, setActivityOpen } = useStudio();
  const { locale } = usePrefs();
  const t = useT();
  const L = useLabels();
  const reduce = useReduce();
  const box = useRef<HTMLDivElement>(null);

  const { running, recentFailures, pollMs } = view.activity;
  const alerts = view.alerts;
  const failed = recentFailures.length;
  const busy = running.length;

  /* Unread is failures + blockers: the two kinds of thing that are waiting on a
     person. Live runs are deliberately NOT counted — a running job is not an
     unread item, and counting it would make the badge tick up and down on its
     own, which trains people to ignore it. */
  const unread = failed + alerts.length;

  const state: IslandState =
    failed > 0 ? 'failed' : busy > 0 ? 'busy' : alerts.length > 0 ? 'attention' : 'calm';

  /* Re-render on the derived cadence so elapsed times and progress advance:
     2.5s while work is live, 4s while open, 15s when idle. */
  const [, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((n) => n + 1), pollMs);
    return () => window.clearInterval(id);
  }, [pollMs]);

  useEffect(() => {
    if (!activityOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActivityOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setActivityOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [activityOpen, setActivityOpen]);

  const restLabel =
    failed > 0
      ? `${failed} ${failed === 1 ? 'failure' : 'failures'}`
      : busy > 0
        ? `${busy} ${busy === 1 ? 'run' : 'runs'}`
        : alerts.length > 0
          ? `${alerts.length} awaiting review`
          : 'All clear';

  const move = reduce ? { duration: 0.2 } : ISLAND_SPRING;

  return (
    /* The wrapper reserves the RESTING footprint so the header's row does not
       reflow when the island grows — the island itself is absolute inside it and
       overflows downward, floating over the page the way a notch does. */
    <div ref={box} className="relative h-[34px] w-[150px] shrink-0">
      <motion.div
        layout
        transition={move}
        style={{ borderRadius: activityOpen ? 16 : 10 }}
        className={cn(
          /* `min-h` is not cosmetic: `AnimatePresence mode="wait"` empties the
             box for one commit between exit and enter, and without a floor the
             layout spring gets a collapse-to-nothing to animate through. */
          'island absolute end-0 top-0 z-50 min-h-[34px] overflow-hidden text-ink-900',
          activityOpen ? 'w-[min(392px,calc(100vw-2rem))]' : 'w-[150px]',
        )}
      >
        <AnimatePresence mode="wait" initial={false}>
          {activityOpen ? (
            <motion.div
              key="open"
              layout="position"
              initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
            >
              <Panel
                onClose={() => setActivityOpen(false)}
                pollMs={pollMs}
                n8nUrl={view.data.n8n.url}
              >
                {failed === 0 && busy === 0 && alerts.length === 0 ? (
                  <p className="px-2 py-8 text-center text-body text-ink-500">
                    No active runs or items awaiting review.
                  </p>
                ) : null}

                {recentFailures.map((f) => (
                  <Row
                    key={f.id}
                    tone="critical"
                    icon="x-circle"
                    title={`${L.run(f.kind)} — failed`}
                    detail={f.subject}
                    raw={f.message ?? undefined}
                    meta={since(f.startedAt, locale)}
                  />
                ))}

                {running.map((r) => (
                  <Row
                    key={r.run.id}
                    tone="live"
                    icon="spinner"
                    title={L.run(r.run.kind)}
                    detail={r.run.subject}
                    meta={`${Math.round(r.elapsedSec)}s`}
                    progress={r.progress}
                    overrunning={r.overrunning}
                    expectedMin={Math.round(r.expectedSec / 60)}
                  />
                ))}

                {alerts.map((a) => (
                  <Row
                    key={a.id}
                    tone={a.tone === 'critical' ? 'critical' : 'warning'}
                    icon={a.tone === 'critical' ? 'x-circle' : 'alert'}
                    title={t(a.titleKey, a.params)}
                    detail={t(a.detailKey, a.params)}
                    raw={a.detailRaw}
                    href={a.fixHref}
                    hrefLabel={t(a.fixLabelKey)}
                  />
                ))}
              </Panel>
            </motion.div>
          ) : (
            <motion.button
              key="rest"
              type="button"
              layout="position"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.14 }}
              onClick={() => setActivityOpen(true)}
              aria-expanded={false}
              aria-label={unread > 0 ? t('a11y.alerts') : t('a11y.noAlerts')}
              className="flex h-[34px] w-[150px] items-center gap-2 ps-[11px] pe-[10px]"
            >
              <span className="relative grid h-[16px] w-[16px] shrink-0 place-items-center">
                <Icon name={STATE_ICON[state]} size={13} className={STATE_TONE[state]} />
                {state === 'busy' ? (
                  <span
                    aria-hidden
                    className="absolute inset-0 animate-pulse-ring rounded-full border border-brand-400"
                  />
                ) : null}
              </span>

              <span className="min-w-0 flex-1 truncate text-start text-xs font-medium text-ink-700">
                {restLabel}
              </span>

              {unread > 0 ? (
                <span className="ltr-num grid h-[17px] min-w-[17px] shrink-0 place-items-center rounded-full bg-ink-900 px-[5px] font-mono text-mono-sm font-semibold text-white tabular-nums">
                  {unread}
                </span>
              ) : null}
            </motion.button>
          )}
        </AnimatePresence>
      </motion.div>

      {/* announced even while the island is shut — the entire point of it */}
      <p aria-live="polite" className="sr-only">
        {failed > 0
          ? `${failed} ${failed === 1 ? 'run failed' : 'runs failed'}`
          : busy > 0
            ? `${busy} ${busy === 1 ? 'run in progress' : 'runs in progress'}`
            : alerts.length > 0
              ? `${alerts.length} ${alerts.length === 1 ? 'item awaiting review' : 'items awaiting review'}`
              : 'No active runs'}
      </p>
    </div>
  );
}

/* ── the opened panel ────────────────────────────────────────────────────── */

function Panel({
  children,
  onClose,
  pollMs,
  n8nUrl,
}: {
  children: React.ReactNode;
  onClose: () => void;
  pollMs: number;
  n8nUrl: string;
}) {
  return (
    <div className="w-[min(392px,calc(100vw-2rem))]">
      {/* Separators are `ink-100`, the wash step — on a borderless white panel a
          hairline inside it would read as the edge the panel deliberately does
          not have. */}
      <header className="flex items-center gap-3 border-b border-ink-100 px-4 py-3">
        <h2 className="flex-1 text-card font-semibold text-ink-900">Notification Center</h2>
        <span className="font-mono text-mono-sm uppercase tracking-caps text-ink-500">
          Every {Math.round(pollMs / 1000)}s
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="grid h-[24px] w-[24px] place-items-center rounded-full text-ink-500 transition-colors duration-150 ease-brand hover:bg-ink-100 hover:text-ink-900"
        >
          <Icon name="close" size={12} />
        </button>
      </header>

      <div className="max-h-[min(52vh,420px)] overflow-y-auto p-2">{children}</div>

      <footer className="flex items-center justify-between gap-2 border-t border-ink-100 px-4 py-[10px]">
        <span className="ltr-num truncate font-mono text-mono-sm text-ink-500">n8n · {n8nUrl}</span>
        <Link
          href="/connections"
          className="shrink-0 whitespace-nowrap text-xs font-medium text-brand-600 underline decoration-brand-600/30 decoration-1 underline-offset-[3px] transition-[text-decoration-color] duration-150 ease-brand hover:decoration-brand-600"
        >
          Run history
        </Link>
      </footer>
    </div>
  );
}

/* ── one notification ────────────────────────────────────────────────────── */

type RowTone = 'critical' | 'warning' | 'live';

const TONE_ICON: Record<RowTone, string> = {
  critical: 'text-critical-ink',
  warning: 'text-warning-ink',
  live: 'text-brand-600',
};

/**
 * A row is `ink-50` on white — the reference component's "rows one step off the
 * panel", inverted for a light surface. That single step is what lets the list
 * read as separated items without a single divider between them.
 */
function Row({
  tone,
  icon,
  title,
  detail,
  raw,
  meta,
  href,
  hrefLabel,
  progress,
  overrunning,
  expectedMin,
}: {
  tone: RowTone;
  icon: string;
  title: string;
  detail?: string;
  /** a platform's own error text — reproduced verbatim, never translated */
  raw?: string;
  meta?: string;
  href?: string;
  hrefLabel?: string;
  progress?: number;
  overrunning?: boolean;
  expectedMin?: number;
}) {
  const body = (
    <div className="flex items-start gap-[10px]">
      <span className="mt-[1px] grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-white">
        <Icon name={icon} size={11} className={TONE_ICON[tone]} />
      </span>

      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <p className="min-w-0 flex-1 truncate text-body font-medium text-ink-900">{title}</p>
          {meta ? (
            <span className="ltr-num shrink-0 font-mono text-mono-sm text-ink-500 tabular-nums">
              {meta}
            </span>
          ) : null}
        </div>

        {detail ? (
          <p className="mt-[2px] line-clamp-2 text-xs leading-relaxed text-ink-600">{detail}</p>
        ) : null}

        {raw ? (
          <p className="ltr-num mt-[6px] rounded-in bg-critical-wash px-[9px] py-[6px] font-mono text-mono-sm leading-relaxed text-critical-ink">
            {raw}
          </p>
        ) : null}

        {typeof progress === 'number' ? (
          <div className="mt-[7px]">
            <span className="block h-[4px] w-full overflow-hidden rounded-full bg-ink-150">
              <motion.span
                className={cn(
                  'block h-full rounded-full',
                  overrunning ? 'bg-warning-lift' : 'bg-brand-500',
                )}
                initial={false}
                animate={{ width: `${progress}%` }}
                transition={{ duration: 0.3 }}
              />
            </span>
            <p className={cn('mt-[4px] text-xs', overrunning ? 'text-warning-ink' : 'text-ink-500')}>
              {overrunning
                ? `Taking longer than usual — expected ${expectedMin}m`
                : `${progress}% · expected ${expectedMin}m`}
            </p>
          </div>
        ) : null}

        {href && hrefLabel ? (
          <span className="mt-[6px] inline-block font-medium text-brand-600 underline decoration-brand-600/30 decoration-1 underline-offset-[3px] transition-[text-decoration-color] duration-150 ease-brand group-hover/row:decoration-brand-600">
            {hrefLabel}
          </span>
        ) : null}
      </div>
    </div>
  );

  const shell = 'group/row block rounded-in bg-ink-50 px-[10px] py-[10px]';

  /* A row with a fix is a link; a row without one is not pretending to be
     clickable. */
  return href ? (
    <Link
      href={href}
      className={cn(shell, 'mb-[6px] transition-colors duration-150 ease-brand hover:bg-ink-100')}
    >
      {body}
    </Link>
  ) : (
    <div className={cn(shell, 'mb-[6px]')}>{body}</div>
  );
}
