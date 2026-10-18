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
import { emitMascotEvent } from '@/components/uwu/useMascot';

const DEMOS = {
  clip: ClipStrip,
  caption: CaptionSwap,
  gate: AssistantGate,
  feed: TeamFeed,
} as const;

const CARD_ACCENTS = ['#E04F26', '#38BDF8', '#A855F7', '#2DD4BF'] as const;

export function Features() {
  const { locale } = usePrefs();
  const isAr = locale === 'ar';
  const { FEATURES } = getSiteContent(locale);
  const [activeCard, setActiveCard] = useState<number>(0);

  return (
    <div className="mx-auto mt-6 w-full max-w-[1080px]">
      <div className="grid gap-4 md:grid-cols-2">
        {FEATURES.map((f, idx) => {
          const Demo = f.demo ? DEMOS[f.demo] : null;
          const accent = CARD_ACCENTS[idx % CARD_ACCENTS.length] ?? '#E04F26';
          const selected = activeCard === idx;

          return (
            <Spotlight
              key={f.title}
              tone={f.ink ? 'ink' : 'paper'}
              className="h-full rounded-canvas"
            >
              <article
                onClick={() => setActiveCard(idx)}
                className={cn(
                  'relative flex h-full flex-col justify-between overflow-hidden rounded-canvas border p-6 transition-[transform,box-shadow,border-color] duration-240 ease-brand hover:-translate-y-0.5',
                  f.ink
                    ? 'on-ink border-ink-900 bg-ink-900 text-white shadow-lift'
                    : selected
                      ? 'border-ink-900 bg-white text-ink-900 shadow-lift'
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

                {/* Top Header: Flat Containerless Icon + Eyebrow + Interactive Simulate Pill */}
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

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActiveCard(idx);
                        emitMascotEvent({
                          state: 'working',
                          title: f.title,
                          message: f.body,
                          durationMs: 3400,
                        });
                      }}
                      className={cn(
                        'inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-mono-xs font-semibold transition-colors',
                        f.ink
                          ? 'border-white/15 bg-white/10 text-white/90 hover:border-brand-500 hover:bg-brand-500'
                          : 'border-ink-200 bg-ink-50 text-ink-700 hover:border-ink-900 hover:bg-ink-900 hover:text-white',
                      )}
                    >
                      <Icon name="bolt" size={11} />
                      <span>{isAr ? `معاينة 0${idx + 1}` : `Live 0${idx + 1}`}</span>
                    </button>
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
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'hidden') return;
      setI((n) => (n + 1) % TEAM_FEED.length);
    }, 2200);
    return () => window.clearInterval(id);
  }, [TEAM_FEED.length, paused]);

  return (
    <div
      className="flex flex-col gap-2"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      <div className="grid grid-cols-3 gap-2">
        {TEAM_FEED.map((row, n) => {
          const on = n === i;
          return (
            <motion.button
              key={row.name}
              type="button"
              onClick={() => setI(n)}
              initial={false}
              animate={{ opacity: on ? 1 : 0.55 }}
              transition={{ duration: reduce ? DUR.fast : DUR.swap, ease: EASE }}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-in border px-2.5 py-1.5 text-start transition-colors',
                on ? 'border-ink-900 bg-ink-50' : 'border-ink-150 bg-white hover:border-ink-300',
              )}
            >
              <Avatar name={row.name} size={18} />
              <span className="min-w-0 flex-1 truncate text-xs font-semibold text-ink-900">
                {row.name}
              </span>
              {on ? (
                <span aria-hidden className="block h-1.5 w-1.5 shrink-0 rounded-full bg-info-lift" />
              ) : null}
            </motion.button>
          );
        })}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.button
          key={TEAM_FEED[i % TEAM_FEED.length]?.status}
          type="button"
          onClick={() => setI((n) => (n + 1) % TEAM_FEED.length)}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
          transition={{ duration: DUR.num, ease: EASE }}
          className="w-fit cursor-pointer"
        >
          <StatusPill tone="info" icon="spinner">
            {TEAM_FEED[i % TEAM_FEED.length]?.status}
          </StatusPill>
        </motion.button>
      </AnimatePresence>
    </div>
  );
}
