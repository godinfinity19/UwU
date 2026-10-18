'use client';

import { getSiteContent } from './content';
import { usePrefs } from '@/lib/prefs';
import { Icon } from '@/components/ui/Icon';

const STEP_ICONS = ['sparkles', 'bolt', 'check'] as const;

export function Steps() {
  const { locale } = usePrefs();
  const { STEPS } = getSiteContent(locale);
  const isAr = locale === 'ar';

  return (
    <div className="relative mt-6">
      {/* Horizontal Connecting Line on Desktop */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-12 top-1/2 hidden h-px -translate-y-1/2 border-t border-dashed border-ink-300 lg:block"
      />

      <div className="relative grid gap-4 lg:grid-cols-3">
        {STEPS.map((step, i) => {
          const iconName = STEP_ICONS[i] ?? 'sparkles';
          return (
            <article
              key={step.title}
              className="group relative flex flex-col justify-between rounded-card border border-ink-200 bg-white p-5 shadow-card transition-[transform,box-shadow,border-color] duration-240 ease-brand hover:-translate-y-0.5 hover:border-ink-300 hover:shadow-lift"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-in border border-brand-200 bg-brand-50 font-mono text-mono font-bold text-brand-600">
                    0{i + 1}
                  </span>
                  <span className="eyebrow">
                    {i === 0
                      ? isAr
                        ? 'الخطوة الأولى · الإشارة'
                        : 'STEP 01 · TRIGGER'
                      : i === 1
                        ? isAr
                          ? 'الخطوة الثانية · الأتمتة'
                          : 'STEP 02 · BROKER DAG'
                        : isAr
                          ? 'الخطوة الثالثة · الاعتماد'
                          : 'STEP 03 · SIGN-OFF'}
                  </span>
                </div>

                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border border-ink-150 bg-ink-50 text-ink-600 transition-colors group-hover:border-brand-200 group-hover:bg-brand-50 group-hover:text-brand-600">
                  <Icon name={iconName} size={13} />
                </span>
              </div>

              <div className="mt-4">
                <h3 className="text-sub font-bold leading-snug tracking-tight text-ink-900">
                  {step.title}
                </h3>
                <p className="mt-1.5 text-body leading-relaxed text-ink-600">
                  {step.body}
                </p>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
