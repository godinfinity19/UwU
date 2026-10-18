'use client';

import { getSiteContent } from './content';
import { usePrefs } from '@/lib/prefs';
import { Icon } from '@/components/ui/Icon';

const STEP_ICONS = ['sparkles', 'bolt', 'check'] as const;
const STEP_COLORS = ['#E04F26', '#38BDF8', '#2DD4BF'] as const;

export function Steps() {
  const { locale } = usePrefs();
  const { STEPS } = getSiteContent(locale);
  const isAr = locale === 'ar';

  return (
    <div className="mx-auto mt-6 w-full max-w-[1080px]">
      <div className="overflow-hidden rounded-canvas border border-ink-200 bg-white shadow-card">
        <div className="grid divide-y divide-ink-150 lg:grid-cols-3 lg:divide-x lg:divide-y-0 rtl:lg:divide-x-reverse">
          {STEPS.map((step, i) => {
            const iconName = STEP_ICONS[i] ?? 'sparkles';
            const color = STEP_COLORS[i] ?? '#E04F26';

            return (
              <article
                key={step.title}
                className="group relative flex flex-col justify-between p-6 transition-colors duration-200 hover:bg-ink-50/60"
              >
                {/* Top Laser Bar */}
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
                  style={{ backgroundColor: color }}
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
                      className="ltr-num font-mono text-sub font-bold leading-none opacity-35"
                      style={{ color }}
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
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
}
