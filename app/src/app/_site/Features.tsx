'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';

import { getSiteContent } from './content';
import { AssistantGate, CaptionSwap, ClipStrip } from './FeatureDemos';
import { cn } from '@/lib/cn';
import { DUR, EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Avatar } from '@/components/ui/Avatar';
import { Spotlight } from '@/components/motion/Spotlight';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

const DEMOS = {
  clip: ClipStrip,
  caption: CaptionSwap,
  gate: AssistantGate,
  feed: TeamFeed,
} as const;

const CARD_ACCENTS = ['#E04F26', '#38BDF8', '#A855F7', '#2DD4BF'] as const;

export function Features() {
  const { locale } = usePrefs();
  const { FEATURES } = getSiteContent(locale);

  return (
    <div className="mx-auto mt-6 w-full max-w-[1080px]">
      <div className="grid gap-4 md:grid-cols-2">
        {FEATURES.map((f, idx) => {
          const Demo = f.demo ? DEMOS[f.demo] : null;
          const accent = CARD_ACCENTS[idx % CARD_ACCENTS.length] ?? '#E04F26';

          return (
            <Spotlight
              key={f.title}
              tone={f.ink ? 'ink' : 'paper'}
              className="h-full rounded-canvas"
            >
              <article
                className={cn(
                  'relative flex h-full flex-col justify-between overflow-hidden rounded-canvas border p-6 transition-[transform,box-shadow,border-color] duration-240 ease-brand hover:-translate-y-0.5',
                  f.ink
                    ? 'on-ink border-ink-900 bg-ink-900 text-white shadow-lift'
                    : 'border-ink-200 bg-white text-ink-900 shadow-card hover:border-ink-300 hover:shadow-lift',
                )}
              >
                {/* Top Specular Laser Accent */}
                <span
                  aria-hidden
                  className="pointer-events-none absolute inset-x-0 top-0 h-[2px]"
                  style={{
                    background: `linear-gradient(90deg, transparent 0%, ${accent} 50%, transparent 100%)`,
                  }}
                />

                {f.pattern ? (
                  <span
                    aria-hidden
                    className={cn(
                      'pointer-events-none absolute inset-0 opacity-60',
                      f.pattern === 'cut' ? 'pat-cut' : 'pat-grid',
                    )}
                  />
                ) : null}

                {/* Top Header: Flat Containerless Icon + Eyebrow + Index */}
                <div className="relative">
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      {/* 100% Flat Containerless Icon — Zero Box / Zero Border */}
                      <span
                        className="inline-flex shrink-0 items-center justify-center"
                        style={{ color: accent }}
                      >
                        <Icon name={f.icon} size={22} strokeWidth={2} />
                      </span>
                      <p
                        className={cn(
                          'font-mono text-mono-xs font-semibold uppercase tracking-widest',
                          f.ink ? 'text-white/65' : 'text-ink-500',
                        )}
                      >
                        {f.eyebrow}
                      </p>
                    </div>

                    <span
                      className={cn(
                        'font-mono text-mono-xs font-bold',
                        f.ink ? 'text-white/40' : 'text-ink-400',
                      )}
                    >
                      0{idx + 1}
                    </span>
                  </div>

                  {/* Single-Line Impactful Title */}
                  <h3
                    className={cn(
                      'mt-3 text-sub font-bold leading-snug tracking-tight',
                      f.ink ? 'text-white' : 'text-ink-900',
                    )}
                  >
                    {f.title}
                  </h3>

                  <p
                    className={cn(
                      'mt-2 text-body leading-relaxed',
                      f.ink ? 'text-white/75' : 'text-ink-600',
                    )}
                  >
                    {f.body}
                  </p>
                </div>

                {/* Bottom Full-Width Interactive Demo Stage */}
                {Demo ? (
                  <div
                    className={cn(
                      'relative mt-5 border-t pt-4',
                      f.ink ? 'border-white/10' : 'border-ink-150',
                    )}
                  >
                    <Demo />
                  </div>
                ) : null}
              </article>
            </Spotlight>
          );
        })}
      </div>
    </div>
  );
}

function TeamFeed() {
  const reduce = useReduce();
  const { locale } = usePrefs();
  const { TEAM_FEED } = getSiteContent(locale);
  const [i, setI] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      setI((n) => (n + 1) % TEAM_FEED.length);
    }, 1900);
    return () => window.clearInterval(id);
  }, [TEAM_FEED.length]);

  return (
    <div className="flex flex-col gap-2">
      <ul className="grid grid-cols-3 gap-2">
        {TEAM_FEED.map((row, n) => {
          const on = n === i;
          return (
            <motion.li
              key={row.name}
              initial={false}
              animate={{ opacity: on ? 1 : 0.45 }}
              transition={{ duration: reduce ? DUR.fast : DUR.swap, ease: EASE }}
              className={cn(
                'flex items-center gap-2 rounded-in border px-2.5 py-1.5',
                on ? 'border-ink-300 bg-ink-50' : 'border-ink-150 bg-white',
              )}
            >
              <Avatar name={row.name} size={18} />
              <span className="min-w-0 flex-1 truncate text-xs font-medium text-ink-900">
                {row.name}
              </span>
              {on ? (
                <span aria-hidden className="block h-1.5 w-1.5 shrink-0 rounded-full bg-info-lift" />
              ) : null}
            </motion.li>
          );
        })}
      </ul>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={TEAM_FEED[i % TEAM_FEED.length]?.status}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={{ duration: DUR.num, ease: EASE }}
        >
          <StatusPill tone="info" icon="spinner">
            {TEAM_FEED[i % TEAM_FEED.length]?.status}
          </StatusPill>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
