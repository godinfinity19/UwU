'use client';

import { motion } from 'framer-motion';

import { ENVIRONMENTS } from './content';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * Where the automation runs — five floating windows.
 *
 * Geometry off the sketch:
 *
 *  · each window is **33% of the shell and ≈2.8 : 1** — wide and short, which is
 *    what makes it read as a window rather than a card;
 *  · they sit in **two columns inset two grid columns from each edge** (3–6 and
 *    7–10 of 12), so the middle of the section stays open;
 *  · the end column is **pushed down half a card**, which is what produces the
 *    cascade in the drawing. Five equal boxes on a grid read as a comparison
 *    table — the opposite of "these are windows in your own environment".
 *  · inside: the state chip in the **top start corner**, the big name **under it
 *    on the start side**, and the two mono lines on the **end side**.
 *
 * **Only n8n says "connected", and that is deliberate.** The sketch put a green
 * tick on all five; four of them are not wired, and the capability registry is the
 * product's own answer to exactly this temptation. A green tick on an integration
 * that does not exist is not optimism — it is the reader finding out after they
 * pay. Flip `state` in `content.ts` the day one of them ships.
 */
export function Environments() {
  const start = ENVIRONMENTS.filter((_, i) => i % 2 === 0);
  const end = ENVIRONMENTS.filter((_, i) => i % 2 === 1);

  return (
    <div className="mt-10 grid gap-6 lg:grid-cols-12">
      <div className="flex flex-col gap-6 lg:col-span-4 lg:col-start-3">
        {start.map((env, i) => (
          <Window key={env.name} env={env} phase={i * 2} />
        ))}
      </div>

      {/* half a card down — the cascade */}
      <div className="flex flex-col gap-6 lg:col-span-4 lg:col-start-7 lg:mt-[82px]">
        {end.map((env, i) => (
          <Window key={env.name} env={env} phase={i * 2 + 1} />
        ))}
      </div>
    </div>
  );
}

function Window({ env, phase }: { env: (typeof ENVIRONMENTS)[number]; phase: number }) {
  const reduce = useReduce();
  const live = env.state === 'live';

  return (
    <motion.article
      className="glass-lite flex h-[164px] flex-col justify-between rounded-canvas p-5"
      animate={reduce ? undefined : { y: [0, -7, 0] }}
      transition={{ duration: 6 + phase * 0.55, ease: EASE, repeat: Infinity }}
    >
      {live ? (
        <span className="inline-flex w-fit items-center gap-[5px] rounded-sm border border-success-line bg-success-wash px-2 py-[3px] font-mono text-mono-sm uppercase tracking-wide text-success-ink">
          <span aria-hidden className="h-[6px] w-[6px] rounded-full bg-success-lift" />
          متصل
        </span>
      ) : (
        <span className="inline-flex w-fit items-center gap-[5px] rounded-sm border border-dashed border-ink-300 px-2 py-[3px] font-mono text-mono-sm uppercase tracking-wide text-ink-500">
          <Icon name="clock" size={10} strokeWidth={2} />
          قريبًا
        </span>
      )}

      <div className="flex items-end justify-between gap-4">
        <p className={cn('ltr-num text-tile font-bold tracking-tight', live ? 'text-ink-900' : 'text-ink-500')}>
          {env.name}
        </p>

        <div className="flex min-w-0 flex-col items-end gap-[3px] text-end">
          {env.lines.map((line) => (
            <span key={line} className="truncate font-mono text-mono-lg text-ink-500">
              {line}
            </span>
          ))}
        </div>
      </div>
    </motion.article>
  );
}
