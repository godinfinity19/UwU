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
 * This REPLACES the floating bottom capsule and the header's separate bell.
 * Two surfaces telling one story is two places to look and two chances to miss
 * the thing that matters, so there is now exactly one.
 *
 * ## Why a morph and not a dropdown
 *
 * A dropdown *appears*: a new box arrives over the page and the trigger stays
 * behind, so the eye has to find the relationship between them. This expands —
 * the same element grows from pill to panel — which is the whole idea behind
 * Apple's Dynamic Island: the resting state and the open state are one object,
 * so nothing has to be re-located when it opens.
 *
 * That is a single `motion.div` carrying `layout`. The contents swap inside it
 * while framer-motion animates the box, and `overflow: hidden` clips the
 * exchange — the clip is not a detail, it is what makes the growth read as one
 * surface stretching rather than two panels crossfading.
 *
 * ## Where the look comes from
 *
 * The owner asked for the glass of a specific Framer community component
 * («Notification Center» by Ali Çorak). Its measured values were `#141414`
 * panel, `#1E1E1E` rows, a pill trigger, ~10-11px row radius and a three-layer
 * shadow. Those map onto tokens we ALREADY have — `ink-900` is `#18171A` and
 * `ink-850` is `#201F24`, within a couple of points of the source — so the look
 * is reproduced without a single new colour entering the system.
 *
 * The component's CODE is not reused. It is licence-restricted, it is written
 * in Framer's own component API against inline styles, and its copy is typed by
 * hand per instance. What was taken is the interaction — a bell, an unread
 * count, an expanding panel, a list of title/detail/date — which is a pattern,
 * not an asset.
 *
 * ## The one thing ours does that the source cannot
 *
 * The source lists text somebody typed. This lists **derived state**: alerts
 * from `deriveAlerts`, live runs, and failed runs — the same values the hero
 * and the activity view already read. Nothing here is authored, so nothing here
 * can be out of date.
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
      ? `${failed} ${failed === 1 ? 'عطل' : 'أعطال'}`
      : busy > 0
        ? `${busy} ${busy === 1 ? 'تشغيلة' : 'تشغيلات'}`
        : alerts.length > 0
          ? `${alerts.length} محتاج نظرك`
          : 'كل حاجة هادية';

  const move = reduce ? { duration: 0.2 } : ISLAND_SPRING;

  return (
    /* The wrapper reserves the RESTING footprint so the header's row does not
       reflow when the island grows — the island itself is absolute inside it and
       overflows downward, floating over the page the way a notch does. */
    <div ref={box} className="relative h-[34px] w-[132px] shrink-0">
      <motion.div
        layout
        transition={move}
        style={{ borderRadius: activityOpen ? 22 : 999 }}
        className={cn(
          /* `min-h` is not cosmetic: `AnimatePresence mode="wait"` empties the
             box for one commit between exit and enter, and without a floor the
             layout spring gets a collapse-to-nothing to animate through. */
          'island absolute end-0 top-0 z-50 min-h-[34px] overflow-hidden text-white',
          activityOpen ? 'w-[min(392px,calc(100vw-2rem))]' : 'w-[132px]',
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
                  <p className="px-2 py-8 text-center text-body text-white/45">
                    مفيش شغل جاري ولا حاجة محتاجة نظرك.
                  </p>
                ) : null}

                {recentFailures.map((f) => (
                  <Row
                    key={f.id}
                    tone="critical"
                    icon="x-circle"
                    title={`${L.run(f.kind)} — فشل`}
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
              className="flex h-[34px] w-[132px] items-center gap-2 ps-[11px] pe-[10px]"
            >
              <span className="relative grid h-[16px] w-[16px] shrink-0 place-items-center">
                <Icon
                  name={STATE_ICON[state]}
                  size={13}
                  className={
                    state === 'failed'
                      ? 'text-critical-lift'
                      : state === 'busy'
                        ? 'text-brand-lift'
                        : state === 'attention'
                          ? 'text-warning-lift'
                          : 'text-success-lift'
                  }
                />
                {state === 'busy' ? (
                  <span
                    aria-hidden
                    className="absolute inset-0 animate-pulse-ring rounded-full border border-brand-lift"
                  />
                ) : null}
              </span>

              <span className="min-w-0 flex-1 truncate text-start text-xs font-medium text-white/90">
                {restLabel}
              </span>

              {unread > 0 ? (
                <span className="ltr-num grid h-[17px] min-w-[17px] shrink-0 place-items-center rounded-full bg-white px-[5px] font-mono text-mono-sm font-semibold text-ink-900 tabular-nums">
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
          ? `${failed} تشغيلة فشلت`
          : busy > 0
            ? `${busy} تشغيلة بتشتغل`
            : alerts.length > 0
              ? `${alerts.length} حاجة محتاجة نظرك`
              : 'مفيش شغل جاري'}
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
      <header className="flex items-center gap-3 border-b border-white/[0.07] px-4 py-3">
        <h2 className="flex-1 text-card font-semibold text-white">مركز الإشعارات</h2>
        <span className="font-mono text-mono-sm uppercase tracking-caps text-white/35">
          كل {Math.round(pollMs / 1000)} ثانية
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="إغلاق"
          className="grid h-[24px] w-[24px] place-items-center rounded-full text-white/45 transition-colors duration-150 ease-brand hover:bg-white/10 hover:text-white"
        >
          <Icon name="close" size={12} />
        </button>
      </header>

      <div className="max-h-[min(52vh,420px)] overflow-y-auto p-2">{children}</div>

      <footer className="flex items-center justify-between gap-2 border-t border-white/[0.07] px-4 py-[10px]">
        <span className="ltr-num truncate font-mono text-mono-sm text-white/35">n8n · {n8nUrl}</span>
        <Link
          href="/connections"
          className="inline-flex shrink-0 items-center gap-[4px] rounded-full border border-white/15 bg-white/[0.06] px-[9px] py-[3px] text-xs text-white/75 transition-colors duration-150 ease-brand hover:border-white/35 hover:bg-white/15 hover:text-white"
        >
          سجل التشغيلات
          <Icon name="chevron-left" size={10} className="ltr:rotate-180" />
        </Link>
      </footer>
    </div>
  );
}

/* ── one notification ────────────────────────────────────────────────────── */

type RowTone = 'critical' | 'warning' | 'live';

const TONE_ICON: Record<RowTone, string> = {
  critical: 'text-critical-lift',
  warning: 'text-warning-lift',
  live: 'text-brand-lift',
};

/**
 * A row is `ink-850` on `ink-900` — the source's `#1E1E1E` on `#141414`, which
 * is the whole reason its list reads as separated without a single divider.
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
    <>
      <div className="flex items-start gap-[10px]">
        <span className="mt-[1px] grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full bg-white/[0.07]">
          <Icon name={icon} size={11} className={TONE_ICON[tone]} />
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline gap-2">
            <p className="min-w-0 flex-1 truncate text-body font-medium text-white">{title}</p>
            {meta ? (
              <span className="ltr-num shrink-0 font-mono text-mono-sm text-white/35 tabular-nums">
                {meta}
              </span>
            ) : null}
          </div>

          {detail ? (
            <p className="mt-[2px] line-clamp-2 text-xs leading-relaxed text-white/50">{detail}</p>
          ) : null}

          {raw ? (
            <p className="ltr-num mt-[6px] rounded-in border border-critical-lift/25 bg-critical-lift/[0.08] px-[9px] py-[6px] font-mono text-mono-sm leading-relaxed text-critical-lift">
              {raw}
            </p>
          ) : null}

          {typeof progress === 'number' ? (
            <div className="mt-[7px]">
              <span className="block h-[4px] w-full overflow-hidden rounded-full bg-white/10">
                <motion.span
                  className={cn(
                    'block h-full rounded-full',
                    overrunning ? 'bg-warning-lift' : 'bg-brand-lift',
                  )}
                  initial={false}
                  animate={{ width: `${progress}%` }}
                  transition={{ duration: 0.3 }}
                />
              </span>
              <p className={cn('mt-[4px] text-xs', overrunning ? 'text-warning-lift' : 'text-white/40')}>
                {overrunning
                  ? `بياخد وقت أطول من المعتاد — المتوقع ${expectedMin} دقيقة`
                  : `${progress}% · المتوقع ${expectedMin} دقيقة`}
              </p>
            </div>
          ) : null}

          {href && hrefLabel ? (
            <span className="mt-[7px] inline-flex items-center gap-[4px] rounded-full border border-white/15 bg-white/[0.06] px-[8px] py-[2px] font-mono text-mono-sm text-white/65 transition-colors duration-150 ease-brand group-hover/row:border-white/35 group-hover/row:bg-white/15 group-hover/row:text-white">
              {hrefLabel}
              <Icon name="chevron-left" size={10} className="ltr:rotate-180" />
            </span>
          ) : null}
        </div>
      </div>
    </>
  );

  const shell = 'group/row block rounded-in bg-ink-850 px-[10px] py-[10px]';

  /* A row with a fix is a link; a row without one is not pretending to be
     clickable. */
  return href ? (
    <Link
      href={href}
      className={cn(shell, 'mb-[6px] transition-colors duration-150 ease-brand hover:bg-ink-800')}
    >
      {body}
    </Link>
  ) : (
    <div className={cn(shell, 'mb-[6px]')}>{body}</div>
  );
}
