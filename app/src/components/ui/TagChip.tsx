'use client';

import { motion } from 'framer-motion';
import type { ReactNode } from 'react';

import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/*
 * DesignBookmark's Tag Input (`motion-src/tag-input/tags.js`), its springs as written there: a chip is born at the
 * width of its word and pops in from half its size; removed, its width shrinks and it fades, so the chips after it
 * slide over on their own.
 */
const spring = (stiffness: number, damping: number) => ({ type: 'spring', stiffness, damping, mass: 1 }) as const;
const WIDTH = spring(340, 26);
const SCALE = spring(420, 16);
const FADE = spring(300, 26);

/**
 * One tag, hashtag, account name or chosen value, as a capsule with its own remove button (the stamp's tag: full
 * radius). The one shape every small custom badge a person writes takes (the owner's word of 2026-11-18, ADR-124).
 * Put it in an `AnimatePresence` so it can leave. Under reduced motion it appears and goes at once.
 */
export function TagChip({ children, removeLabel, onRemove }: { children: ReactNode; removeLabel: string; onRemove: () => void }) {
  const reduce = useReduce();
  return (
    <motion.li
      layout={reduce ? false : 'position'}
      initial={reduce ? false : { width: 0, scale: 0.5, opacity: 0 }}
      animate={{ width: 'auto', scale: 1, opacity: 1 }}
      exit={reduce ? { opacity: 0, transition: { duration: 0 } } : { width: 0, scale: 0.6, opacity: 0 }}
      transition={{ width: WIDTH, scale: SCALE, opacity: FADE, layout: WIDTH }}
      className="inline-flex h-7 shrink-0 overflow-hidden rounded-full bg-ink-100 text-ink-900"
    >
      <span className="inline-flex items-center gap-0.5 whitespace-nowrap pe-1 ps-2.5 text-xs font-medium">
        <bdi>{children}</bdi>
        <button
          type="button"
          onClick={onRemove}
          aria-label={removeLabel}
          className="grid size-5 place-items-center rounded-full text-ink-600 transition-colors duration-150 ease-brand hover:bg-ink-150 hover:text-ink-900"
        >
          <Icon name="close" size={11} strokeWidth={2.2} />
        </button>
      </span>
    </motion.li>
  );
}
