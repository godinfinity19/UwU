'use client';

import { AnimatePresence, motion } from 'framer-motion';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { SPRING } from '@/lib/motion';
import { useT } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Button } from '@/components/ui/Button';

import type { FieldControl, FieldSentence } from './source-field-model';
import { OpenTakeout } from './takeout/field-face';

/** The field's frame (`source-field.tsx`): the slot its sentence stands in, and the place its rows change in. */

/** What the field says, and the one control beside it: one slot, as tall as its longest sentences, so nothing below moves as they change. */
export function SentenceSlot({
  id,
  sentence,
  control,
  cure,
  onCustomise,
  onConnect,
}: {
  id: string;
  sentence: FieldSentence;
  control: FieldControl | null;
  /** what mends a refused start */
  cure: ReactNode;
  onCustomise: () => void;
  onConnect: () => void;
}) {
  const t = useT();
  // a cure can be a whole paragraph, and the way to Google Takeout is a long button: on a narrow field they stack
  const stacks = control === 'cure' || control === 'takeout';
  return (
    <div
      className={cn(
        'flex min-h-[80px] [@container(min-width:520px)]:min-h-[56px]',
        stacks
          ? 'flex-col items-start justify-center gap-1 [@container(min-width:520px)]:flex-row [@container(min-width:520px)]:items-center [@container(min-width:520px)]:justify-between [@container(min-width:520px)]:gap-3'
          : 'items-center justify-between gap-3',
      )}
    >
      <p id={id} role="status" className={cn('min-w-0 text-body leading-snug', sentence.failed ? 'text-critical-ink' : 'text-ink-700')}>
        {t(sentence.key, sentence.params)}
      </p>
      {control ? (
        <div className={control === 'cure' ? 'min-w-0 max-w-full [@container(min-width:520px)]:max-w-[50%]' : 'shrink-0'}>
          {control === 'cure' ? (
            cure
          ) : control === 'takeout' ? (
            <OpenTakeout />
          ) : (
            <Button type="button" variant="paper" size="sm" onClick={control === 'customise' ? onCustomise : onConnect}>
              {t(control === 'customise' ? 'lts.customise' : 'lts.field.connect')}
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

/** One thing leaving the capsule upwards as the next comes in under it. */
export function Swap({ id, children }: { id: string; children: ReactNode }) {
  const reduce = useReduce();
  return (
    <div className="relative h-full min-w-0 flex-1 overflow-hidden rounded-e-in [container-type:inline-size]">
      <AnimatePresence initial={false}>
        <motion.div
          key={id}
          className="absolute inset-0"
          initial={reduce ? false : { opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, y: -12, transition: { duration: 0.16 } }}
          transition={SPRING.settle}
        >
          {children}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
