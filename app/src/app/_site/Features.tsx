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
import { Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { StatusPill } from '@/components/ui/Pill';

const DEMOS = {
  clip: ClipStrip,
  caption: CaptionSwap,
  gate: AssistantGate,
  feed: TeamFeed,
} as const;

export function Features() {
  const { locale } = usePrefs();
  const { FEATURES } = getSiteContent(locale);

  return (
    <div className="mx-auto mt-6 w-full max-w-[1080px]">
      <div className="grid gap-4 lg:grid-cols-12">
        {FEATURES.map((f) => {
          const Demo = f.demo ? DEMOS[f.demo] : null;
          return (
            <div key={f.title} className={f.span === 7 ? 'lg:col-span-7' : 'lg:col-span-5'}>
              <Spotlight tone={f.ink ? 'ink' : 'paper'} className="h-full rounded-card">
                <Card tone={f.ink ? 'ink' : 'paper'} className="relative min-h-[176px] overflow-hidden">
                  {f.pattern ? (
                    <span
                      aria-hidden
                      className={cn(
                        'pointer-events-none absolute inset-0',
                        f.pattern === 'cut' ? 'pat-cut' : 'pat-grid',
                      )}
                    />
                  ) : null}

                  <div className="relative flex flex-1 gap-4">
                    <div className="flex min-w-0 flex-1 flex-col">
                      <div className="flex items-start gap-3">
                        <span
                          className={cn(
                            'grid h-[36px] w-[36px] shrink-0 place-items-center rounded-in border',
                            f.ink
                              ? 'border-white/15 bg-ink-850 text-brand-lift'
                              : 'border-ink-150 bg-brand-50 text-brand-600',
                          )}
                        >
                          <Icon name={f.icon} size={17} />
                        </span>

                        <div className="min-w-0">
                          <p className={cn('eyebrow', f.ink && 'text-white/55')}>{f.eyebrow}</p>
                          <h3
                            className={cn(
                              'mt-1 text-sub font-bold leading-snug tracking-tight',
                              f.ink && 'text-white',
                            )}
                          >
                            {f.title}
                          </h3>
                        </div>
                      </div>

                      <p
                        className={cn(
                          'mt-3 max-w-[48ch] text-body leading-relaxed',
                          f.ink ? 'text-white/70' : 'text-ink-600',
                        )}
                      >
                        {f.body}
                      </p>
                    </div>

                    {Demo ? (
                      <div
                        className={cn(
                          'hidden shrink-0 flex-col justify-center sm:flex',
                          f.span === 7 ? 'w-[248px]' : 'w-[168px]',
                        )}
                      >
                        <Demo />
                      </div>
                    ) : null}
                  </div>
                </Card>
              </Spotlight>
            </div>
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
    <ul className="flex w-full shrink-0 flex-col justify-center gap-2">
      {TEAM_FEED.map((row, n) => {
        const on = n === i;
        return (
          <motion.li
            key={row.name}
            initial={false}
            animate={{ opacity: on ? 1 : 0.4 }}
            transition={{ duration: reduce ? DUR.fast : DUR.swap, ease: EASE }}
            className="flex items-center gap-2 rounded-in border border-ink-150 bg-white px-2 py-[6px]"
          >
            <Avatar name={row.name} size={20} />
            <span className="min-w-0 flex-1 truncate text-xs text-ink-900">{row.name}</span>

            <AnimatePresence mode="wait" initial={false}>
              {on ? (
                <motion.span
                  key={row.status}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
                  transition={{ duration: DUR.num, ease: EASE }}
                  className="shrink-0"
                >
                  <span aria-hidden className="block h-[6px] w-[6px] rounded-full bg-info-lift" />
                  <span className="sr-only">{row.status}</span>
                </motion.span>
              ) : null}
            </AnimatePresence>
          </motion.li>
        );
      })}

      <li className="mt-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.span
            key={TEAM_FEED[i % TEAM_FEED.length]?.status}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: DUR.num, ease: EASE }}
            className="block"
          >
            <StatusPill tone="info" icon="spinner">
              {TEAM_FEED[i % TEAM_FEED.length]?.status}
            </StatusPill>
          </motion.span>
        </AnimatePresence>
      </li>
    </ul>
  );
}
