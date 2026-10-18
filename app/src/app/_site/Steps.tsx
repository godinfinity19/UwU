'use client';

import { motion } from 'framer-motion';
import { useState } from 'react';

import { getSiteContent } from './content';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';
import { emitMascotEvent } from '@/components/uwu/useMascot';

const STEP_ICONS = ['sparkles', 'bolt', 'check'] as const;
const STEP_COLORS = ['#E04F26', '#38BDF8', '#2DD4BF'] as const;

const STEP_ACTIONS_EN = [
  { btn: 'Fire Input Signal', status: 'Signal captured · 12ms AST ready' },
  { btn: 'Route Broker DAG', status: 'n8n + Zapier + AI Cortex synced' },
  { btn: 'Approve & Dispatch', status: 'Published across 5 networks ✓' },
] as const;

const STEP_ACTIONS_AR = [
  { btn: 'إرسال إشارة البدء', status: 'تم التقاط الإشارة · تحليل خلال 12ms' },
  { btn: 'توجيه مسار السمسار', status: 'تم مزامنة n8n و Zapier والذكاء الاصطناعي' },
  { btn: 'اعتماد ونشر فوري', status: 'تم النشر عبر 5 منصات بنجاح ✓' },
] as const;

export function Steps() {
  const { locale } = usePrefs();
  const { STEPS } = getSiteContent(locale);
  const isAr = locale === 'ar';
  const reduce = useReduce();

  const [activeStep, setActiveStep] = useState<number>(0);
  const [completedSteps, setCompletedSteps] = useState<number[]>([0]);

  const actions = isAr ? STEP_ACTIONS_AR : STEP_ACTIONS_EN;

  const handleSelectStep = (idx: number) => {
    setActiveStep(idx);
    setCompletedSteps((prev) => (prev.includes(idx) ? prev : [...prev, idx]));
    if (idx === 2) {
      emitMascotEvent({
        state: 'project_success',
        title: isAr ? 'اكتمل مسار الإطلاق الثلاثي' : '3-Phase Dispatch Complete',
        message: isAr
          ? 'تم تحويل الإشارة الخام إلى نشر متزامن عبر 5 منصات'
          : 'Raw signal transformed and dispatched across all 5 networks',
        durationMs: 3600,
      });
    }
  };

  const handleRunSequence = () => {
    setActiveStep(0);
    setCompletedSteps([0]);
    window.setTimeout(() => {
      setActiveStep(1);
      setCompletedSteps([0, 1]);
    }, 550);
    window.setTimeout(() => {
      setActiveStep(2);
      setCompletedSteps([0, 1, 2]);
      emitMascotEvent({
        state: 'success',
        title: isAr ? 'تم تشغيل مسار الأتمتة بالكامل' : 'Full Playbook Executed',
        message: isAr
          ? 'المرحلة 01 ← المرحلة 02 ← المرحلة 03 اكتملت بنجاح'
          : 'Phase 01 → Phase 02 → Phase 03 executed autonomously',
        durationMs: 3800,
      });
    }, 1100);
  };

  return (
    <div className="mx-auto mt-6 w-full max-w-[1080px]">
      <div className="overflow-hidden rounded-canvas border border-ink-200 bg-white shadow-card">
        {/* Top Interactive Playbook Control Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink-150 bg-ink-50/70 px-6 py-3">
          <div className="flex items-center gap-2.5">
            <span className="h-2 w-2 rounded-full bg-brand-500" />
            <span className="font-mono text-mono-xs font-semibold uppercase tracking-widest text-ink-600">
              {isAr
                ? 'محاكي مسار التشغيل التفاعلي · اضغط على أي مرحلة للتنفيذ'
                : 'INTERACTIVE EXECUTION PLAYBOOK · CLICK ANY PHASE TO SIMULATE'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleRunSequence}
            className="inline-flex cursor-pointer items-center gap-1.5 rounded-full bg-ink-900 px-3.5 py-1 font-mono text-mono-xs font-semibold text-white transition-colors hover:bg-brand-600"
          >
            <Icon name="bolt" size={11} className="text-brand-lift" />
            <span>
              {isAr ? 'تشغيل المسار المتسلسل (01 ← 03)' : 'Run Full Sequence (01 → 03)'}
            </span>
          </button>
        </div>

        <div className="grid divide-y divide-ink-150 lg:grid-cols-3 lg:divide-x lg:divide-y-0 rtl:lg:divide-x-reverse">
          {STEPS.map((step, i) => {
            const iconName = STEP_ICONS[i] ?? 'sparkles';
            const color = STEP_COLORS[i] ?? '#E04F26';
            const on = activeStep === i;
            const done = completedSteps.includes(i);
            const act = actions[i] ?? actions[0];

            return (
              <div
                key={step.title}
                onClick={() => handleSelectStep(i)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectStep(i);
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
                              ? 'المرحلة 02 · الأتمتة'
                              : 'PHASE 02 · BROKER DAG'
                            : isAr
                              ? 'المرحلة 03 · الاعتماد'
                              : 'PHASE 03 · SIGN-OFF'}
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

                {/* Interactive Step Trigger Footer */}
                <div className="mt-5 flex items-center justify-between gap-2 border-t border-ink-150 pt-3.5">
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-mono-xs font-semibold transition-colors"
                    style={{
                      borderColor: on ? color : '#DCDAD5',
                      backgroundColor: on ? `${color}14` : '#FFFFFF',
                      color: on ? color : '#5B5963',
                    }}
                  >
                    <Icon name={done ? 'check' : iconName} size={11} />
                    <span>{act.btn}</span>
                  </span>

                  <span className="truncate font-mono text-mono-xs text-ink-500">
                    {on ? act.status : isAr ? 'اضغط للمعاينة' : 'Click to run'}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
