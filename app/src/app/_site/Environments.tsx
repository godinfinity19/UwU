'use client';

import { motion } from 'framer-motion';

import { getSiteContent } from './content';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

const ENGINE_ACCENTS = ['#E04F26', '#2DD4BF', '#F59E0B', '#A855F7'] as const;

export function Environments() {
  const { locale } = usePrefs();
  const { ENVIRONMENTS } = getSiteContent(locale);
  const isAr = locale === 'ar';

  return (
    <div className="mx-auto mt-6 grid max-w-[1080px] gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {ENVIRONMENTS.map((env, i) => (
        <Window
          key={env.name}
          env={env}
          index={i}
          accent={ENGINE_ACCENTS[i % ENGINE_ACCENTS.length] ?? '#E04F26'}
          isAr={isAr}
        />
      ))}
    </div>
  );
}

function Window({
  env,
  index,
  accent,
  isAr,
}: {
  env: ReturnType<typeof getSiteContent>['ENVIRONMENTS'][number];
  index: number;
  accent: string;
  isAr: boolean;
}) {
  const reduce = useReduce();
  const live = env.state === 'live';

  return (
    <motion.article
      className={cn(
        'relative flex h-[156px] flex-col justify-between overflow-hidden rounded-card border p-4 transition-[transform,box-shadow,border-color] duration-240 ease-brand hover:-translate-y-1 hover:shadow-lift',
        live
          ? 'border-ink-200 bg-white shadow-card'
          : 'border-ink-200/80 bg-white/75 shadow-hair backdrop-blur-md',
      )}
      animate={reduce ? undefined : { y: [0, -4, 0] }}
      transition={{ duration: 5.5 + index * 0.6, ease: EASE, repeat: Infinity }}
    >
      {/* Top Specular Accent Line */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
        style={{
          background: live
            ? `linear-gradient(90deg, transparent 0%, ${accent} 50%, transparent 100%)`
            : 'linear-gradient(90deg, transparent 0%, rgba(141,139,149,0.35) 50%, transparent 100%)',
        }}
      />

      <div className="flex items-center justify-between gap-2">
        {live ? (
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-success-line bg-success-wash px-2.5 py-0.5 font-mono text-mono-xs font-semibold uppercase tracking-wide text-success-ink">
            <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-success-lift" />
            {isAr ? 'متصل' : 'Active Node'}
          </span>
        ) : (
          <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-dashed border-ink-300 bg-ink-50 px-2.5 py-0.5 font-mono text-mono-xs uppercase tracking-wide text-ink-500">
            <Icon name="clock" size={10} strokeWidth={2} />
            {isAr ? 'قريبًا' : 'Standby'}
          </span>
        )}

        <span className="font-mono text-mono-xs font-semibold text-ink-400">
          0{index + 1}
        </span>
      </div>

      <div>
        <p
          className={cn(
            'ltr-num text-stat font-bold tracking-tight',
            live ? 'text-ink-900' : 'text-ink-600',
          )}
        >
          {env.name}
        </p>

        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {env.lines.map((line) => (
            <span
              key={line}
              className="truncate rounded-sm border border-ink-150 bg-ink-50 px-1.5 py-0.5 font-mono text-mono-xs text-ink-600"
            >
              {line}
            </span>
          ))}
        </div>
      </div>
    </motion.article>
  );
}
