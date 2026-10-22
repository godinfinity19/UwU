'use client';

import { motion } from 'framer-motion';
import { useState } from 'react';

import { getSiteContent } from './content';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';
import { BuildChip } from '@/components/ui/SoonBadge';

/* trigger · approve · run — in the order the cards are laid out */
const STEP_ICONS = ['sparkles', 'check', 'bolt'] as const;
const STEP_COLORS = ['#E04F26', '#38BDF8', '#2DD4BF'] as const;

/**
 * The three phases of a run. Selecting a phase highlights it; nothing here runs
 * anything. The footer of a phase lists what it depends on with each item's
 * state from the registry, which is where the old footer printed made-up
 * results ("Signal captured · 12ms", "n8n + Zapier + AI Cortex synced",
 * "Published across 5 networks ✓") and the mascot congratulated a sequence that
 * never executed (ADR-058).
 */
export function Steps() {
  const { locale } = usePrefs();
  const { BROKER_NAME, STEPS, STEPS_HEAD } = getSiteContent(locale);
  const isAr = locale === 'ar';
  const reduce = useReduce();

  const [activeStep, setActiveStep] = useState<number>(0);

  return (
    <div className="mx-auto mt-6 w-full max-w-[1080px]">
      <div className="overflow-hidden rounded-canvas border border-ink-200 bg-white shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-150 bg-ink-50/70 px-6 py-3">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-brand-500" />
            <span className="font-mono text-mono-xs font-semibold uppercase tracking-widest text-ink-600">
              {STEPS_HEAD.label}
            </span>
          </div>
        </div>

        <div className="grid divide-y divide-ink-150 lg:grid-cols-3 lg:divide-x lg:divide-y-0 rtl:lg:divide-x-reverse">
          {STEPS.map((step, i) => {
            const iconName = STEP_ICONS[i] ?? 'sparkles';
            const color = STEP_COLORS[i] ?? '#E04F26';
            const on = activeStep === i;

            return (
              <div
                key={step.title}
                onClick={() => setActiveStep(i)}
                role="button"
                tabIndex={0}
                aria-pressed={on}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveStep(i);
                  }
                }}
                className={cn(
                  'group relative flex cursor-pointer flex-col justify-between p-6 text-start transition-colors duration-200',
                  on ? 'bg-ink-50/90' : 'bg-white hover:bg-ink-50/45',
                )}
              >
                {/* Top Laser Bar */}
                <motion.span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 top-0 h-[3px]"
                  style={{ backgroundColor: color }}
                  initial={false}
                  animate={{ opacity: on ? 1 : 0.35 }}
                  transition={{ duration: reduce ? 0 : 0.25, ease: EASE }}
                />

                <div>
                  {/* Header: Flat Containerless Icon + Eyebrow + Large Flat Number */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      {/* 100% Flat Containerless Icon */}
                      <span
                        className="inline-flex shrink-0 items-center justify-center transition-transform duration-200 group-hover:scale-110"
                        style={{ color }}
                      >
                        <Icon name={iconName} size={20} strokeWidth={2} />
                      </span>
                      <span className="font-mono text-mono-xs font-semibold uppercase tracking-widest text-ink-500">
                        {i === 0
                          ? isAr
                            ? 'المرحلة 01 · الإشارة'
                            : 'PHASE 01 · TRIGGER'
                          : i === 1
                            ? isAr
                              ? 'المرحلة 02 · الاعتماد'
                              : 'PHASE 02 · SIGN-OFF'
                            : isAr
                              ? 'المرحلة 03 · التشغيل'
                              : 'PHASE 03 · RUN'}
                      </span>
                    </div>

                    <span
                      className="ltr-num font-mono text-sub font-bold leading-none transition-opacity"
                      style={{ color, opacity: on ? 0.9 : 0.35 }}
                    >
                      0{i + 1}
                    </span>
                  </div>

                  <h3 className="mt-4 text-sub font-bold leading-snug tracking-tight text-ink-900">
                    {step.title}
                  </h3>
                  <p className="mt-2 text-body leading-relaxed text-ink-600">
                    {step.body}
                  </p>
                </div>

                {step.parts ? (
                  <div className="mt-5 flex flex-wrap items-center gap-1.5 border-t border-ink-150 pt-3.5">
                    {step.parts.map((id) => (
                      <BuildChip key={id} id={id} name={BROKER_NAME(id)} />
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
