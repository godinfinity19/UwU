'use client';

/**
 * ── "@" in a caption suggests whom to mention (the owner's word of 2026-11-18, ADR-124) ──
 *
 * DesignBookmark's Mention Picker (`motion-src/mention-picker/mention.js`), its springs as written there, on the field
 * the person already types in: under the "@" being typed, a list of the workspace's own accounts and the handles it
 * mentioned before (`readMentions`). Each letter narrows it: rows that stop matching fold away and the rest close up
 * (soft 260 24, fade 420 32), the list's height follows (soft), and a highlight with a stiff leading edge and a soft
 * trailing one stretches between rows (620 36 / 190 19). The arrows move it, Enter or Tab writes "@name " in place of
 * what was typed, Escape closes the list and only the list. The text stays text: each platform turns "@name" into a
 * mention where its own API does.
 */

import { AnimatePresence, animate, motion, useMotionValue, useTransform } from 'framer-motion';
import { createContext, useContext, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { springOf } from '@/lib/motion';
import { insertMention, matching, mentionAt, type MentionSuggestion } from '@/lib/publishing/mention-handles';
import { useT } from '@/lib/prefs';
import { useSteadyId } from '@/lib/steady-id';
import { initialOf } from '@/lib/text';
import { useReduce } from '@/components/motion/reduce';

import { endOf } from './LetterLimit';

const SOFT = springOf(260, 24);
const FADE = springOf(420, 32);
const LEAD = springOf(620, 36);
const TRAIL = springOf(190, 19);
const ROW = 40;
const PAD = 4;
/** the most rows the list shows at once */
const MOST = 6;
const LIST_WIDTH = 216;

/** The suggestions the publish window read as it opened; an empty list turns the picker off. */
export const MentionContext = createContext<readonly MentionSuggestion[]>([]);

type Field = HTMLInputElement | HTMLTextAreaElement;
type Open = { readonly query: string; readonly start: number; readonly caret: number; readonly x: number; readonly y: number };

/**
 * The picker for one field: call its handlers from the field and draw its `layer` beside it, inside the same
 * positioned box. `fieldProps` are the field's own attributes for a screen reader while the list is open.
 */
export function useMentionPicker({ field, value, onChange }: { field: { readonly current: Field | null }; value: string; onChange: (next: string) => void }) {
  const t = useT();
  const reduce = useReduce();
  const suggestions = useContext(MentionContext);
  const listId = useSteadyId();
  const [open, setOpen] = useState<Open | null>(null);
  const [active, setActive] = useState(0);
  const top = useMotionValue(PAD);
  const bottom = useMotionValue(PAD + ROW);
  const height = useTransform([top, bottom], ([a = 0, b = 0]: number[]) => Math.max(ROW - 12, b - a));
  const shown = open ? matching(suggestions, open.query).slice(0, MOST) : [];
  const listOpen = shown.length > 0;
  const selected = Math.min(active, Math.max(0, shown.length - 1));
  const optionId = (index: number): string => `${listId}-${index}`;
  const lastQuery = useRef<string | null>(null);

  const moveTo = (index: number, snap = false): void => {
    const nextTop = PAD + index * ROW;
    if (snap || reduce) {
      top.jump(nextTop);
      bottom.jump(nextTop + ROW);
    } else {
      const down = index > selected;
      animate(top, nextTop, down ? TRAIL : LEAD);
      animate(bottom, nextTop + ROW, down ? LEAD : TRAIL);
    }
    setActive(index);
  };

  /** Reads where the caret is after a keystroke or a click, and opens, narrows or closes the list. */
  const look = (): void => {
    const el = field.current;
    if (!el || suggestions.length === 0) return;
    const caret = el.selectionStart ?? el.value.length;
    const found = el.selectionStart === el.selectionEnd ? mentionAt(el.value, caret) : null;
    if (!found) {
      setOpen(null);
      lastQuery.current = null;
      return;
    }
    const point = endOf(el, el.value.slice(0, found.start));
    // the list hangs under the "@", kept inside the field's width
    const x = Math.max(0, Math.min(point.x - 12, el.clientWidth - LIST_WIDTH));
    setOpen({ ...found, caret, x, y: point.y });
    if (lastQuery.current !== found.query) moveTo(0, lastQuery.current === null);
    lastQuery.current = found.query;
  };

  const choose = (index: number): void => {
    const row = shown[index];
    const el = field.current;
    if (!row || !open || !el) return;
    const next = insertMention(el.value, open.start, open.caret, row.handle);
    onChange(next.text);
    setOpen(null);
    lastQuery.current = null;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(next.caret, next.caret);
    });
  };

  const onKeyDown = (event: KeyboardEvent<Field>): boolean => {
    if (!listOpen) return false;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const by = event.key === 'ArrowDown' ? 1 : -1;
      moveTo((selected + by + shown.length) % shown.length);
      return true;
    }
    if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      choose(selected);
      return true;
    }
    if (event.key === 'Escape') {
      // only the list closes: the window this field sits in stays open
      event.preventDefault();
      event.stopPropagation();
      setOpen(null);
      return true;
    }
    return false;
  };

  const fieldProps = listOpen
    ? { 'aria-autocomplete': 'list' as const, 'aria-controls': listId, 'aria-activedescendant': optionId(selected) }
    : { 'aria-autocomplete': suggestions.length > 0 ? ('list' as const) : undefined };

  const layer: ReactNode = (
    <>
      <AnimatePresence>
        {listOpen && open ? (
          <motion.div
            key="mentions"
            initial={{ opacity: 0, y: -6, height: 0 }}
            animate={{ opacity: 1, y: 0, height: shown.length * ROW + PAD * 2 }}
            exit={{ opacity: 0, y: -6, height: 0 }}
            transition={reduce ? { duration: 0 } : { opacity: FADE, y: FADE, height: SOFT }}
            className="absolute z-30 overflow-hidden rounded-in border border-ink-150 bg-white shadow-pop"
            style={{ left: open.x, top: open.y + 14, width: LIST_WIDTH }}
          >
            <motion.div aria-hidden className="pointer-events-none absolute inset-x-1 rounded-md bg-ink-100" style={{ top, height }} />
            <ul id={listId} role="listbox" aria-label={t('mention.list')} className="relative" style={{ padding: PAD }}>
              <AnimatePresence initial={false}>
                {shown.map((row, index) => (
                  <motion.li
                    key={row.handle}
                    id={optionId(index)}
                    role="option"
                    aria-selected={index === selected}
                    layout={reduce ? false : 'position'}
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={reduce ? { duration: 0 } : { opacity: FADE, scale: FADE, layout: SOFT }}
                    onPointerDown={(event) => event.preventDefault()}
                    onPointerMove={() => index !== selected && moveTo(index)}
                    onClick={() => choose(index)}
                    className="relative flex cursor-pointer items-center gap-2.5 px-2.5 text-body"
                    style={{ height: ROW }}
                  >
                    <span
                      aria-hidden
                      data-initial={initialOf(row.handle)}
                      className={cn(
                        'grid size-6 shrink-0 place-items-center rounded-full text-xs font-semibold before:content-[attr(data-initial)]',
                        row.own ? 'bg-ink-900 text-white' : 'bg-ink-150 text-ink-800',
                      )}
                    />
                    <span dir="ltr" className="min-w-0 flex-1 truncate font-medium text-ink-900">
                      @{row.handle}
                    </span>
                    {row.own ? <span className="shrink-0 text-xs text-ink-600">{t('mention.own')}</span> : null}
                  </motion.li>
                ))}
              </AnimatePresence>
            </ul>
          </motion.div>
        ) : null}
      </AnimatePresence>
      <span role="status" className="sr-only">
        {listOpen ? t('mention.count', { n: shown.length }) : ''}
      </span>
    </>
  );

  return { look, onKeyDown, fieldProps, layer, enabled: suggestions.length > 0 };
}
