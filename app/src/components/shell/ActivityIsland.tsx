'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useRef } from 'react';

import { hangBelow, pageDirection, useAnchorRect } from '@/lib/anchor';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { useT } from '@/lib/prefs';
import { usePopover } from '@/lib/usePopover';
import { useWorkspace } from '@/lib/workspace/provider';
import type { WorkflowRun } from '@/lib/workspace/types';
import { ENGINE_REGISTRY, type EngineId } from '@/lib/engines/registry';
import { statusKey, waitsForFile } from '@/app/(dashboard)/workflows/clips-model';
import { useUploads } from '@/app/(dashboard)/workflows/upload/upload-provider';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';
import { Portal } from '@/components/ui/Portal';
import { RingingBell } from '@/components/ui/RingingBell';

/** The panel's width before a phone narrows it. */
const PANEL_WIDTH = 380;

/**
 * The one place the product reports what is running and what is blocked.
 * At rest it is a quiet capsule — "All quiet" — because a header that carries
 * live readouts competes with the page. Open, it lists the derived alerts
 * (each a link to where it is fixed) and the runs in flight. A run whose file
 * is not in is in flight and listed, but never counted or drawn as running.
 */
export function ActivityIsland() {
  const { view, activityOpen, setActivityOpen } = useWorkspace();
  const { uploadOf } = useUploads();
  const reduce = useReduce();
  const t = useT();
  const trigger = useRef<HTMLButtonElement>(null);

  const inFlight = view.runs.running;
  const waiting = inFlight.filter((run) => waitsForFile(run, uploadOf(run.id)?.state));
  const wordOf = (run: WorkflowRun) => statusKey(run, uploadOf(run.id)?.state);
  const running = inFlight.length - waiting.length;
  const attention = view.alerts.length;
  const quiet = inFlight.length === 0 && attention === 0;

  /*
   * A non-modal panel: focus in as it opens, Escape back to the button, closed
   * by a click outside or focus leaving it (W-29). Portalled and placed under
   * the button (`lib/anchor.ts`): inside the blurred top bar it could not blur
   * the page, and the page's words showed through it.
   */
  const { panelRef, onPanelKey } = usePopover({ open: activityOpen, onClose: () => setActivityOpen(false), trigger });
  const rect = useAnchorRect(trigger, activityOpen);

  const [firstWaiting] = waiting;
  const label = quiet
    ? t('act.quiet')
    : attention > 0
      ? t('act.attention', { n: attention })
      : running === 0 && firstWaiting
        ? t(wordOf(firstWaiting))
        : t('act.running', { n: running });

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setActivityOpen(!activityOpen)}
        aria-expanded={activityOpen}
        // the words stay ink in every state: a bar turns thick over whatever scrolls under it, and over a dark picture
        // that is a grey on which the critical red reads 4.3:1 (measured, ISSUES `CL-148`); the state's colour is the mark's
        className="glass-tile flex h-[34px] items-center gap-2 rounded-full ps-2.5 pe-3 text-xs font-medium text-ink-700 transition-[background-color,color] duration-150 ease-brand hover:bg-white/85"
      >
        {/* the activity bell (ADR-124): it rings when a new alert arrives; it and its dot keep the state's colour */}
        <span className={cn('relative grid h-[16px] w-[16px] place-items-center', attention > 0 ? 'text-critical-ink' : running > 0 ? 'text-brand-600' : 'text-ink-600')}>
          <RingingBell rings={attention} />
          <span
            aria-hidden
            className={cn(
              'absolute -end-0.5 -top-0.5 size-1.5 rounded-full',
              attention > 0 ? 'bg-critical-ink' : running > 0 ? 'bg-brand-500' : 'bg-success-lift',
            )}
          />
          {running > 0 && !reduce ? (
            <motion.span
              aria-hidden
              className="absolute -end-0.5 -top-0.5 size-1.5 rounded-full bg-brand-500"
              animate={{ scale: [1, 2.2], opacity: [0.5, 0] }}
              transition={{ duration: 1.6, ease: 'easeOut', repeat: Infinity }}
            />
          ) : null}
        </span>
        <span className="sr-only">{t('a11y.activity')}: </span>
        {/* the status is the button's words; on a phone only the dot shows, and the words stay for a screen reader */}
        <span className="sr-only sm:not-sr-only">{label}</span>
      </button>

      <AnimatePresence>
        {activityOpen && rect ? (
          <Portal>
            <motion.div
              ref={panelRef}
              role="dialog"
              aria-label={t('act.title')}
              onKeyDown={onPanelKey}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4, scale: 0.98 }}
              transition={{ duration: 0.2, ease: EASE }}
              style={hangBelow(rect, { width: PANEL_WIDTH, dir: pageDirection(), viewport: window.innerWidth })}
              className="sheet rounded-card p-2 shadow-pop"
            >
              <p className="eyebrow px-3 pb-1 pt-2">{t('act.title')}</p>

              {quiet ? (
                <p className="px-3 pb-3 pt-1 text-body text-ink-600">{t('act.empty')}</p>
              ) : (
                <ul className="flex flex-col gap-0.5">
                  {view.alerts.map((a) => (
                    <li key={a.id}>
                      <Link
                        href={a.href ?? '/overview'}
                        onClick={() => setActivityOpen(false)}
                        className="flex items-start gap-3 rounded-in px-3 py-2 transition-colors duration-150 ease-brand hover:bg-white/70"
                      >
                        <Icon
                          name={a.tone === 'bad' ? 'alert' : a.tone === 'warn' ? 'clock' : 'info'}
                          size={14}
                          className={cn('mt-[2px] shrink-0', a.tone === 'bad' ? 'text-critical-ink' : a.tone === 'warn' ? 'text-warning-ink' : 'text-ink-600')}
                        />
                        <span className="min-w-0 flex-1 text-body text-ink-900">{t(a.key, a.params)}</span>
                        <Icon name="chevron-right" size={12} className="mt-[3px] shrink-0 text-ink-400 rtl:rotate-180" />
                      </Link>
                    </li>
                  ))}
                  {inFlight.slice(0, 6).map((r) => {
                    const isWaiting = waiting.includes(r);
                    return (
                      <li key={r.id} className="flex items-center gap-3 px-3 py-2">
                        {isWaiting ? (
                          <span aria-hidden className="h-2 w-2 shrink-0 rounded-full bg-ink-300" />
                        ) : (
                          <motion.span
                            aria-hidden
                            className="h-2 w-2 shrink-0 rounded-full bg-brand-500"
                            animate={reduce ? {} : { opacity: [1, 0.35, 1] }}
                            transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                          />
                        )}
                        <span dir="auto" className="min-w-0 flex-1 truncate text-body text-ink-900 align-page">{r.workflowName ?? t('runs.unnamed')}</span>
                        {isWaiting ? <span className="shrink-0 text-xs text-ink-600">{t(wordOf(r))}</span> : null}
                        <EngineName engine={view.data.connections.find((c) => c.id === r.connectionId)?.engine} />
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="mt-1 border-t border-ink-900/[0.07] px-3 py-2">
                <Link
                  href="/runs"
                  onClick={() => setActivityOpen(false)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 transition-colors duration-150 ease-brand hover:text-brand-700"
                >
                  {t('action.viewAll')}
                  {/* an arrow points the way the page reads — left in Arabic */}
                  <Icon name="arrow-right" size={12} className="rtl:-scale-x-100" />
                </Link>
              </div>
            </motion.div>
          </Portal>
        ) : null}
      </AnimatePresence>
    </>
  );
}

/**
 * The engine a running run belongs to. A run whose connection is not loaded
 * names no engine at all — with two built engines, a default would be a guess
 * presented as a fact.
 */
function EngineName({ engine }: { engine: EngineId | undefined }) {
  if (!engine) return null;
  return <span className="shrink-0 font-mono text-mono-sm text-ink-600">{ENGINE_REGISTRY[engine].name}</span>;
}
