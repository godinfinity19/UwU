'use client';

/**
 * ── A panel that drills into pages, like settings on a phone (ADR-124) ───────
 *
 * Kokonut UI's Stack Panel (`kokonutui.com/docs/navigation/stack-panel`, MIT, by @dorianbaffier), rebuilt with what the
 * product already uses (framer-motion 11, our tokens and reduced-motion reader) and its timing kept: a page is pushed
 * on a 0.42 s spring with no bounce, the panel's height follows on 0.38 s, the page underneath moves a third as far,
 * and letting a page go past a third of the width (or flicking it at 500 px/s) pops it. The row that opens a page
 * flies its label up into the header as the page's title; Back, Escape or a swipe toward the reading line's end
 * returns, and focus lands on the row that opened the page. In Arabic pages arrive from the left.
 */

import { AnimatePresence, animate, motion, useAnimate, useMotionValue, useTransform, type PanInfo } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';

import { cn } from '@/lib/cn';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';
import { Icon, type IconName } from '@/components/ui/Icon';

export type StackRow = {
  readonly id: string;
  readonly label: string;
  /** quiet words at the row's end, like a setting's current value */
  readonly detail?: string;
  /** a value that reads left to right in both languages (an address, an email) */
  readonly detailLtr?: boolean;
  readonly icon?: IconName;
  /** the page this row opens */
  readonly to?: string;
  /** an address this row goes to, out of the panel */
  readonly href?: string;
  readonly onSelect?: () => void;
  /** a choice of one in its section: the check shows on the chosen one */
  readonly selected?: boolean;
  readonly tone?: 'default' | 'danger';
  readonly disabled?: boolean;
};

export type StackSection = { readonly title?: string; readonly rows: readonly StackRow[]; readonly footer?: string };
export type StackPage = { readonly title: string; readonly sections: readonly StackSection[] };

const PUSH = { type: 'spring', duration: 0.42, bounce: 0 } as const;
const HEIGHT = { type: 'spring', duration: 0.38, bounce: 0 } as const;
const EASE_OUT = [0.23, 1, 0.32, 1] as const;
const PARALLAX = 0.3;
const POP_DISTANCE = 0.35;
const POP_VELOCITY = 500;

type Origin = { readonly edge: number; readonly top: number; readonly height: number; readonly fontSize: number };

function Title({ text, origin, direction, panel, rtl }: { text: string; origin: Origin | null; direction: 1 | -1; panel: HTMLElement | null; rtl: boolean }) {
  const [scope, run] = useAnimate<HTMLSpanElement>();
  const reduce = useReduce();
  useLayoutEffect(() => {
    const el = scope.current;
    if (!el || !panel) return;
    const side = rtl ? -1 : 1;
    if (!origin || reduce) {
      void run(el, { opacity: [0, 1], x: [side * direction * 24, 0] }, { duration: reduce ? 0 : 0.28, ease: EASE_OUT });
      return;
    }
    const box = panel.getBoundingClientRect();
    const own = el.getBoundingClientRect();
    const scale = origin.fontSize / Number.parseFloat(getComputedStyle(el).fontSize);
    const ownEdge = rtl ? own.right - box.right : own.left - box.left;
    const dx = origin.edge - ownEdge;
    const dy = origin.top + origin.height / 2 - (own.top - box.top + own.height / 2);
    // placed on the row before the first frame, so it never flashes in the header first
    el.style.transform = `translateX(${dx}px) translateY(${dy}px) scale(${scale})`;
    void run(el, { x: [dx, 0], y: [dy, 0], scale: [scale, 1], opacity: [1, 1] }, PUSH);
  }, [scope, run, origin, direction, panel, reduce, rtl]);

  return (
    <motion.span
      ref={scope}
      className="absolute inset-x-0 top-1/2 mx-auto w-fit max-w-[58%] -translate-y-1/2 truncate text-body font-semibold text-ink-900"
      exit={{ opacity: 0, x: (rtl ? -1 : 1) * direction * -40, transition: { duration: 0.18, ease: EASE_OUT } }}
      style={{ transformOrigin: rtl ? 'right center' : 'left center' }}
    >
      {text}
    </motion.span>
  );
}

function RowView({ row, onOpen, onLeave }: { row: StackRow; onOpen: (row: StackRow, label: HTMLElement) => void; onLeave: () => void }) {
  const labelRef = useRef<HTMLSpanElement>(null);
  const content = (
    <>
      {row.icon ? <Icon name={row.icon} size={15} className={cn('shrink-0', row.tone === 'danger' ? 'text-critical-ink' : 'text-ink-600')} /> : null}
      <span ref={labelRef} className={cn('min-w-0 flex-1 truncate text-start text-body', row.tone === 'danger' ? 'font-medium text-critical-ink' : 'text-ink-900')}>
        {row.label}
      </span>
      {row.detail ? (
        <span dir={row.detailLtr ? 'ltr' : undefined} className="max-w-[48%] shrink-0 truncate text-xs text-ink-600">
          {row.detail}
        </span>
      ) : null}
      {row.selected !== undefined ? <Icon name="check" size={15} className={cn('shrink-0 text-brand-600', !row.selected && 'invisible')} /> : null}
      {row.to ? <Icon name="chevron-right" size={15} className="-me-1 shrink-0 text-ink-400 rtl:-scale-x-100" /> : null}
    </>
  );
  const base = 'flex min-h-11 w-full items-center gap-2.5 px-3 py-2';
  const live = 'outline-none transition-colors duration-150 ease-brand hover:bg-ink-50 focus-visible:bg-ink-50 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-500/40 disabled:cursor-not-allowed disabled:opacity-50';
  if (row.href) {
    return (
      <Link href={row.href} data-row={row.id} onClick={onLeave} className={cn(base, live)}>
        {content}
      </Link>
    );
  }
  if (!row.to && !row.onSelect) return <div className={base}>{content}</div>;
  return (
    <button
      type="button"
      data-row={row.id}
      disabled={row.disabled}
      aria-pressed={row.selected}
      onClick={() => labelRef.current && onOpen(row, labelRef.current)}
      className={cn(base, live)}
    >
      {content}
    </button>
  );
}

function Page({ page, onOpen, onLeave, measureRef }: { page: StackPage; onOpen: (row: StackRow, label: HTMLElement) => void; onLeave: () => void; measureRef?: (el: HTMLDivElement | null) => void }) {
  return (
    <div ref={measureRef} className="flex flex-col gap-4 px-2 pb-2.5 pt-1.5">
      {page.sections.map((section, index) => (
        // a page's sections are a fixed, ordered list
        <section key={index}>
          {section.title ? <h3 className="mb-1.5 px-3 text-xs font-medium text-ink-600">{section.title}</h3> : null}
          <ul className="divide-y divide-ink-100 overflow-hidden rounded-in border border-ink-150 bg-white">
            {section.rows.map((row) => (
              <li key={row.id}>
                <RowView row={row} onOpen={onOpen} onLeave={onLeave} />
              </li>
            ))}
          </ul>
          {section.footer ? <p className="mt-1.5 px-3 text-xs leading-5 text-ink-600">{section.footer}</p> : null}
        </section>
      ))}
    </div>
  );
}

/**
 * The panel itself: `pages` by id, starting on `root`. A row with `href` leaves the panel (`onLeave` closes the menu
 * that holds it); a row with `to` pushes its page; a row with `onSelect` acts and stays. `header` is what the root page
 * shows above its pages in place of a title (a person's name and face, say).
 */
export function StackPanel({ pages, root, onLeave, header, backLabel }: { pages: Record<string, StackPage>; root: string; onLeave: () => void; header?: ReactNode; backLabel: string }) {
  const { locale } = usePrefs();
  const rtl = locale === 'ar';
  const side = rtl ? -1 : 1;
  const [stack, setStack] = useState<string[]>([root]);
  const [origin, setOrigin] = useState<Origin | null>(null);
  const [direction, setDirection] = useState<1 | -1>(1);
  const [height, setHeight] = useState<number | 'auto'>('auto');
  const [busy, setBusy] = useState(false);
  const [width, setWidth] = useState(264);
  const panelRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);
  const observer = useRef<ResizeObserver | null>(null);
  const openers = useRef<string[]>([]);
  // the top page's offset; the page under it is drawn from it, so a push, a pop and a swipe move both together
  const x = useMotionValue(0);
  const underX = useTransform(x, (v) => side * -PARALLAX * (width - side * v));
  const shade = useTransform(x, (v) => 0.06 * (1 - Math.min(1, Math.abs(v) / width)));

  const top = stack.at(-1) ?? root;
  const under = stack.length > 1 ? stack.at(-2) : undefined;
  const parent = under ? pages[under] : undefined;

  useEffect(() => {
    const body = bodyRef.current;
    if (!body) return;
    const watch = new ResizeObserver(() => setWidth(body.clientWidth));
    watch.observe(body);
    return () => {
      watch.disconnect();
      observer.current?.disconnect();
    };
  }, []);

  // the panel's height follows the page on top
  const measure = (el: HTMLDivElement | null): void => {
    observer.current?.disconnect();
    if (!el) return;
    observer.current = new ResizeObserver(() => setHeight(el.offsetHeight));
    observer.current.observe(el);
  };

  const push = (row: StackRow, label: HTMLElement): void => {
    row.onSelect?.();
    if (!row.to || !pages[row.to] || busy) return;
    const box = panelRef.current?.getBoundingClientRect();
    const rect = label.getBoundingClientRect();
    setOrigin(box ? { edge: rtl ? rect.right - box.right : rect.left - box.left, top: rect.top - box.top, height: rect.height, fontSize: Number.parseFloat(getComputedStyle(label).fontSize) } : null);
    setDirection(1);
    setBusy(true);
    x.set(side * width);
    const to = row.to;
    openers.current.push(row.id);
    flushSync(() => setStack((held) => [...held, to]));
    void animate(x, 0, PUSH).then(() => setBusy(false));
    backRef.current?.focus({ preventScroll: true });
  };

  const pop = (): void => {
    if (stack.length < 2 || busy) return;
    setOrigin(null);
    setDirection(-1);
    setBusy(true);
    const opener = openers.current.pop();
    const hadFocus = panelRef.current?.contains(document.activeElement);
    void animate(x, side * width, { ...PUSH, duration: 0.34 }).then(() => {
      // both in one frame: the old top unmounts as the offset resets
      flushSync(() => setStack((held) => held.slice(0, -1)));
      x.set(0);
      setBusy(false);
      // the focused Back button just unmounted: land on the row that opened the page, never on the document
      if (hadFocus && opener) {
        const rows = bodyRef.current?.querySelectorAll<HTMLElement>(`[data-row="${CSS.escape(opener)}"]`);
        [...(rows ?? [])].find((el) => !el.closest('[inert]'))?.focus({ preventScroll: true });
      }
    });
  };

  const onDragEnd = (_: unknown, info: PanInfo): void => {
    const travelled = side * x.get();
    if (travelled > width * POP_DISTANCE || side * info.velocity.x > POP_VELOCITY) pop();
    else void animate(x, 0, PUSH);
  };

  // Escape on a deeper page goes back a page, and only that: the menu holding the panel stays open
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape' && stack.length > 1) {
      event.preventDefault();
      event.stopPropagation();
      pop();
    }
  };

  return (
    // reason: Escape is a shortcut for the Back button, which is always there on a deeper page
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div ref={panelRef} onKeyDown={onKeyDown} className="relative overflow-hidden">
      {stack.length > 1 ? (
        <div className="relative z-10 flex h-11 items-center border-b border-ink-100 px-1.5">
          <AnimatePresence initial={false}>
            {parent ? (
              <motion.button
                key="back"
                ref={backRef}
                type="button"
                onClick={pop}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                aria-label={`${backLabel}: ${parent.title}`}
                className="relative z-10 flex max-w-[34%] items-center gap-0.5 rounded-full py-1.5 pe-2 ps-1 text-sm text-ink-600 outline-none transition-colors duration-150 ease-brand hover:bg-ink-50 hover:text-ink-900 focus-visible:ring-2 focus-visible:ring-brand-500/40"
              >
                <Icon name="chevron-left" size={15} className="shrink-0 rtl:-scale-x-100" />
                <span className="truncate">{parent.title}</span>
              </motion.button>
            ) : null}
          </AnimatePresence>
          <AnimatePresence initial={false}>
            <Title key={`${top}-${stack.length}`} text={pages[top]?.title ?? ''} origin={origin} direction={direction} panel={panelRef.current} rtl={rtl} />
          </AnimatePresence>
        </div>
      ) : (
        header
      )}

      <motion.div ref={bodyRef} animate={{ height }} transition={HEIGHT} className="relative">
        {under && pages[under] ? (
          <motion.div key={`${under}-${stack.length - 1}`} aria-hidden inert className="pointer-events-none absolute inset-x-0 top-0" style={{ x: underX }}>
            <Page page={pages[under]} onOpen={() => undefined} onLeave={onLeave} />
            <motion.div className="absolute inset-0 bg-ink-900" style={{ opacity: shade }} />
          </motion.div>
        ) : null}
        {pages[top] ? (
          <motion.div
            key={`${top}-${stack.length}`}
            className="relative bg-paper"
            drag={stack.length > 1 && !busy ? 'x' : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragDirectionLock
            dragElastic={rtl ? { left: 1, right: 0 } : { left: 0, right: 1 }}
            dragMomentum={false}
            onDragEnd={onDragEnd}
            style={{ x, boxShadow: stack.length > 1 ? `${-8 * side}px 0 24px -12px rgb(18 17 21 / 0.18)` : undefined }}
          >
            <Page page={pages[top]} onOpen={push} onLeave={onLeave} measureRef={measure} />
          </motion.div>
        ) : null}
      </motion.div>
    </div>
  );
}
