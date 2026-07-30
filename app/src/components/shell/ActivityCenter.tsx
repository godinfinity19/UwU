'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import { since } from '@/lib/format';
import { T } from '@/lib/motion';
import { usePrefs, useLabels } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { useReduce } from '@/components/motion/reduce';
import { ButtonLink, IconButton } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

/**
 * The live activity centre.
 *
 * It exists because of one specific failure: n8n returns 200 on the publish
 * webhook, the run then dies at a node, and nobody is told. A pipeline whose
 * failures are silent is a pipeline nobody can trust, so this is the surface
 * that refuses to let a run end quietly.
 *
 * Three decisions:
 *
 *  · **Progress is time against the measured expectation**, capped at 98. It
 *    never sits at 100 while work is live. Past the expectation the *wording*
 *    changes — "taking longer than usual" — rather than the bar freezing, which
 *    is the thing that makes people reload and double-submit.
 *  · **Success withdraws itself after six seconds. Failure stays** until it is
 *    acknowledged, carrying the platform's own message rather than a house
 *    string.
 *  · **`aria-live="polite"`**, so a failure is announced even when the panel is
 *    shut — the whole point is that it reaches someone.
 */
export function ActivityCenter() {
  const { view, activityOpen, setActivityOpen } = useStudio();
  const L = useLabels();
  const { locale } = usePrefs();
  const reduce = useReduce();
  const panel = useRef<HTMLDivElement>(null);

  const { running, recentFailures, pollMs } = view.activity;
  const [tick, setTick] = useState(0);

  /* The cadence is derived, not hard-coded at the call site: 2.5s while work is
     live, 4s while the panel is open, 15s when idle. */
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
      if (!panel.current?.contains(e.target as Node)) setActivityOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [activityOpen, setActivityOpen]);

  const busy = running.length > 0;
  const failed = recentFailures.length;

  return (
    <div ref={panel} className="no-print pointer-events-none fixed inset-x-0 bottom-0 z-50 flex flex-col items-center px-4 pb-4">
      <AnimatePresence>
        {activityOpen ? (
          <motion.section
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={T.swap}
            aria-label="مركز النشاط"
            className="pointer-events-auto mb-2 w-full max-w-[520px] overflow-hidden rounded-card border border-ink-150 bg-paper shadow-pop"
          >
            <header className="flex items-center gap-3 border-b border-ink-150 bg-white px-4 py-3">
              <h2 className="flex-1 text-card font-semibold">مركز النشاط</h2>
              <span className="eyebrow">كل {Math.round(pollMs / 1000)} ثانية</span>
              <IconButton name="close" label="إغلاق" size={28} onClick={() => setActivityOpen(false)} />
            </header>

            <div className="max-h-[46vh] overflow-y-auto p-3" data-tick={tick}>
              {running.length === 0 && recentFailures.length === 0 ? (
                <p className="px-2 py-6 text-center text-body text-ink-500">مفيش شغل جاري ولا أعطال مفتوحة.</p>
              ) : null}

              {running.map((r) => (
                <article key={r.run.id} className="rule-dotted flex flex-col gap-2 px-1 py-3">
                  <div className="flex items-center gap-2">
                    <span className="relative grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border border-ink-200 text-ink-600">
                      <Icon name="spinner" size={11} />
                      <span aria-hidden className="absolute inset-0 animate-pulse-ring rounded-full border border-brand-400" />
                    </span>
                    <p className="min-w-0 flex-1 truncate text-body font-medium">{L.run(r.run.kind)}</p>
                    <span className="ltr-num shrink-0 font-mono text-mono-lg text-ink-500 tabular-nums">
                      {Math.round(r.elapsedSec)}s
                    </span>
                  </div>

                  <p className="truncate ps-8 text-xs text-ink-500">{r.run.subject}</p>

                  <div className="ps-8">
                    <span className="block h-[5px] w-full overflow-hidden rounded-full bg-ink-150">
                      <motion.span
                        className={cn('block h-full rounded-full', r.overrunning ? 'bg-warning-ink' : 'bg-brand-500')}
                        initial={false}
                        animate={{ width: `${r.progress}%` }}
                        transition={T.swap}
                      />
                    </span>
                    <p className={cn('mt-1 text-xs', r.overrunning ? 'text-warning-ink' : 'text-ink-500')}>
                      {r.overrunning
                        ? `بياخد وقت أطول من المعتاد — المتوقع ${Math.round(r.expectedSec / 60)} دقيقة`
                        : `${r.progress}% · المتوقع ${Math.round(r.expectedSec / 60)} دقيقة`}
                    </p>
                  </div>
                </article>
              ))}

              {recentFailures.map((f) => (
                <article key={f.id} className="rule-dotted flex flex-col gap-2 px-1 py-3">
                  <div className="flex items-center gap-2">
                    <span className="grid h-[22px] w-[22px] shrink-0 place-items-center rounded-full border border-critical-line bg-critical-wash text-critical-ink">
                      <Icon name="alert" size={11} />
                    </span>
                    <p className="min-w-0 flex-1 truncate text-body font-medium">{L.run(f.kind)} — فشل</p>
                    <span className="shrink-0 text-xs text-ink-500">{since(f.startedAt, locale)}</span>
                  </div>
                  <p className="truncate ps-8 text-xs text-ink-500">{f.subject}</p>
                  {/* the platform's own words, not ours */}
                  {f.message ? (
                    <p className="ltr-num ms-8 rounded-in border border-critical-line bg-critical-wash/60 px-3 py-2 font-mono text-mono-lg leading-relaxed text-critical-ink">
                      {f.message}
                    </p>
                  ) : null}
                </article>
              ))}
            </div>

            <footer className="flex items-center justify-between gap-2 border-t border-ink-150 bg-white px-4 py-3">
              <span className="eyebrow">n8n · {view.data.n8n.url}</span>
              <ButtonLink href="/connections" size="sm" variant="outline" icon="logs">
                سجل التشغيلات
              </ButtonLink>
            </footer>
          </motion.section>
        ) : null}
      </AnimatePresence>

      {/* the pill — always present, because "nothing is happening" is also news */}
      <motion.button
        layout
        transition={T.med}
        type="button"
        onClick={() => setActivityOpen(!activityOpen)}
        aria-expanded={activityOpen}
        className={cn(
          'pointer-events-auto flex items-center gap-2 rounded-full border py-[7px] pe-4 ps-3 shadow-card backdrop-blur-[10px] transition-colors duration-240 ease-brand',
          failed > 0
            ? 'border-critical-line bg-critical-wash/95 text-critical-ink'
            : busy
              ? 'border-ink-900 bg-ink-900/95 text-white on-ink'
              : 'border-ink-200 bg-white/90 text-ink-600 hover:border-ink-300',
        )}
      >
        <span className="relative grid h-[18px] w-[18px] place-items-center">
          <Icon name={failed > 0 ? 'alert' : busy ? 'automations' : 'check'} size={13} />
          {busy && failed === 0 ? (
            <span aria-hidden className="absolute inset-0 animate-pulse-ring rounded-full border border-brand-lift" />
          ) : null}
        </span>
        <span className="text-xs font-medium">
          {failed > 0
            ? `${failed} ${failed === 1 ? 'عطل' : 'أعطال'} محتاجة نظرة`
            : busy
              ? `${running.length} ${running.length === 1 ? 'تشغيلة شغّالة' : 'تشغيلات شغّالة'}`
              : 'كل حاجة هادية'}
        </span>
        <Icon name={activityOpen ? 'chevron-down' : 'chevron-up'} size={12} className="opacity-70" />
      </motion.button>

      {/* announced even while the panel is shut — the entire point */}
      <p aria-live="polite" className="sr-only">
        {failed > 0
          ? `${failed} تشغيلة فشلت`
          : busy
            ? `${running.length} تشغيلة بتشتغل`
            : 'مفيش شغل جاري'}
      </p>
    </div>
  );
}
