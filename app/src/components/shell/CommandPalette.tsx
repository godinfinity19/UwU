'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { ALL_NAV } from '@/lib/nav';
import { useLabels, useT } from '@/lib/prefs';
import { derivePlan } from '@/lib/studio/opportunities';
import { useStudio } from '@/lib/studio/provider';
import { useReduce } from '@/components/motion/reduce';
import { Icon, type IconName } from '@/components/ui/Icon';

type Row = { id: string; group: string; label: string; sub?: string; href: string; icon: IconName };

/**
 * ⌘K.
 *
 * Results are kept in **one flat array** with the group headings computed from
 * it at render time. Nesting the arrays and tracking a (group, index) pair is
 * how every hand-rolled palette ends up with a highlight that vanishes when a
 * group empties out mid-typing.
 */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { view } = useStudio();
  const reduce = useReduce();
  const t = useT();
  const L = useLabels();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];

    for (const item of ALL_NAV) {
      out.push({
        id: `nav-${item.href}`,
        group: t('cmd.g.pages'),
        label: t(item.labelKey),
        sub: item.href,
        href: item.href,
        icon: item.icon,
      });
    }

    for (const s of view.sources.all.slice(0, 12)) {
      out.push({
        id: s.id,
        group: t('cmd.g.sources'),
        label: s.title,
        sub: L.status(s.status),
        href: `/studio/${s.id}`,
        icon: 'film',
      });
    }

    for (const c of view.clips.active.slice(0, 14)) {
      out.push({
        id: c.id,
        group: t('cmd.g.clips'),
        label: c.caption,
        sub: L.status(c.status),
        href: '/pipeline',
        icon: 'scissors',
      });
    }

    for (const i of view.data.ideas) {
      out.push({ id: i.id, group: t('cmd.g.ideas'), label: i.title, sub: i.hook, href: `/ideas/${i.id}`, icon: 'ideas' });
    }

    for (const tool of view.data.tools.slice(0, 16)) {
      out.push({
        id: tool.id,
        group: t('cmd.g.tools'),
        label: tool.name,
        sub: tool.purpose,
        href: `/tools/${tool.id}`,
        icon: 'tool',
      });
    }

    for (const c of view.connections.all) {
      out.push({
        id: `conn-${c.platform}`,
        group: t('cmd.g.platforms'),
        label: L.platform(c.platform),
        sub: L.status(c.status),
        href: '/connections',
        icon: 'link',
      });
    }

    /* Only the unfinished steps. The palette is a way to reach something you
       still have to do; listing a step you already completed would put the
       ladder's history in the way of its next rung. */
    for (const step of derivePlan(view).steps) {
      if (step.state === 'done') continue;
      out.push({
        id: step.id,
        group: t('cmd.g.opps'),
        label: step.title,
        sub: step.state === 'blocked' ? (step.blocker ?? step.reason) : step.cta,
        href: `/opportunities/${step.id}`,
        icon: 'sparkles',
      });
    }

    return out;
  }, [view, t, L]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows.filter((r) => r.group === t('cmd.g.pages'));
    const keywordHit = (r: Row) =>
      ALL_NAV.find((n) => n.href === r.href)?.keywords?.some((k) => k.toLowerCase().includes(q)) ?? false;
    return rows
      .filter((r) => r.label.toLowerCase().includes(q) || r.sub?.toLowerCase().includes(q) || keywordHit(r))
      .slice(0, 40);
  }, [rows, query, t]);

  useEffect(() => setCursor(0), [query]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    const raf = requestAnimationFrame(() => input.current?.focus());
    return () => cancelAnimationFrame(raf);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setCursor((c) => Math.min(c + 1, results.length - 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setCursor((c) => Math.max(c - 1, 0));
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const hit = results[cursor];
        if (hit) {
          router.push(hit.href);
          onClose();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, results, cursor, router, onClose]);

  /* keep the highlighted row in view while arrowing through a long list */
  useEffect(() => {
    list.current?.querySelector<HTMLElement>('[data-on="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [cursor]);

  let lastGroup = '';

  return (
    <AnimatePresence>
      {open ? (
        <div className="no-print fixed inset-0 z-[80] flex items-start justify-center p-4 pt-[12vh]">
          <motion.button
            type="button"
            aria-label="Close"
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={T.med}
            className="fixed inset-0 cursor-default bg-ink-900/40 backdrop-blur-[3px]"
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={T.swap}
            className="relative z-10 w-full max-w-[560px] overflow-hidden rounded-card border border-ink-150 bg-paper shadow-pop"
          >
            <div className="flex items-center gap-3 border-b border-ink-150 bg-white px-4">
              <Icon name="search" size={16} className="shrink-0 text-ink-500" />
              <input
                ref={input}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search pages, clips, tools, platforms…"
                aria-label="Search"
                className="h-[50px] w-full border-0 bg-transparent text-body text-ink-900 outline-none placeholder:text-ink-400"
              />
              <kbd className="ltr-num shrink-0 rounded-sm border border-ink-200 bg-ink-50 px-[5px] py-px font-mono text-mono-xs text-ink-500">
                esc
              </kbd>
            </div>

            <div ref={list} className="max-h-[46vh] overflow-y-auto p-2">
              {results.length === 0 ? (
                <p className="px-3 py-8 text-center text-body text-ink-500">No results for “{query}”</p>
              ) : null}

              {results.map((r, i) => {
                const header = r.group !== lastGroup ? r.group : null;
                lastGroup = r.group;
                const on = i === cursor;
                return (
                  <div key={r.id}>
                    {header ? <p className="eyebrow px-3 pb-1 pt-3">{header}</p> : null}
                    <button
                      type="button"
                      data-on={on}
                      onMouseEnter={() => setCursor(i)}
                      onClick={() => {
                        router.push(r.href);
                        onClose();
                      }}
                      className={cn(
                        'flex w-full items-center gap-3 rounded-in px-3 py-[9px] text-start transition-colors duration-150 ease-brand',
                        on ? 'bg-ink-100' : 'hover:bg-ink-50',
                      )}
                    >
                      <Icon name={r.icon} size={15} className="shrink-0 text-ink-500" />
                      <span className="min-w-0 flex-1 truncate text-body text-ink-900">{r.label}</span>
                      {r.sub ? (
                        <span className="shrink-0 truncate font-mono text-mono-sm text-ink-500">{r.sub}</span>
                      ) : null}
                      {on ? <Icon name="arrow-left" size={12} className="shrink-0 text-ink-500 rtl:rotate-180" /> : null}
                    </button>
                  </div>
                );
              })}
            </div>

            <footer className="flex items-center gap-4 border-t border-ink-150 bg-white px-4 py-2">
              {[
                ['↑↓', 'Navigate'],
                ['↵', 'Open'],
                ['esc', 'Close'],
              ].map(([k, label]) => (
                <span key={k} className="flex items-center gap-[6px]">
                  <kbd className="ltr-num rounded-sm border border-ink-200 bg-ink-50 px-[5px] py-px font-mono text-mono-xs text-ink-500">
                    {k}
                  </kbd>
                  <span className="text-xs text-ink-500">{label}</span>
                </span>
              ))}
            </footer>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
