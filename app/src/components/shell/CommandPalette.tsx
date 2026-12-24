'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import { ENGINE_REGISTRY } from '@/lib/engines/registry';
import { T } from '@/lib/motion';
import { ALL_NAV } from '@/lib/nav';
import { useT } from '@/lib/prefs';
import { useDialog } from '@/lib/useDialog';
import { useWorkspace } from '@/lib/workspace/provider';
import { statusKey } from '@/app/(dashboard)/workflows/clips-model';
import { useUploads } from '@/app/(dashboard)/workflows/upload/upload-provider';
import { useReduce } from '@/components/motion/reduce';
import { Icon, type IconName } from '@/components/ui/Icon';

type Row = { id: string; group: string; label: string; sub?: string; href: string; icon: IconName };

const MAX_RESULTS = 40;
const PALETTE_RUNS = 10;

/**
 * ⌘K. Results live in ONE flat array with the group headings computed at render
 * time — nesting arrays and tracking a (group, index) pair is how a hand-rolled
 * palette ends up with a highlight that vanishes when a group empties mid-typing.
 *
 * Escape, keeping Tab inside, and handing focus back to whatever opened it come
 * from `useDialog`, like every other dialog; the field is its first control, so
 * it takes focus. The palette used to do its own Escape and focus and nothing
 * else — Tab walked out to the page behind the backdrop, and closing left focus
 * on `<body>` (`CL-72`). It keeps only what is its own: the arrows and Enter.
 */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { view } = useWorkspace();
  const { uploadOf } = useUploads();
  const reduce = useReduce();
  const t = useT();
  const [query, setQuery] = useState('');
  const [cursor, setCursor] = useState(0);
  const panel = useRef<HTMLDivElement | null>(null);
  const list = useRef<HTMLDivElement>(null);

  useDialog(open, onClose, panel);

  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    for (const item of ALL_NAV) {
      out.push({ id: `nav-${item.href}`, group: t('cmd.g.pages'), label: t(item.labelKey), sub: item.href, href: item.href, icon: item.icon });
    }
    for (const c of view.data.connections) {
      out.push({
        id: `conn-${c.id}`,
        group: t('cmd.g.engines'),
        label: c.label || ENGINE_REGISTRY[c.engine].name,
        sub: t(`eng.status.${c.status}`),
        href: '/engines',
        icon: 'engine',
      });
    }
    for (const r of view.runs.recent.slice(0, PALETTE_RUNS)) {
      out.push({
        id: `run-${r.id}`,
        group: t('cmd.g.runs'),
        label: r.workflowName ?? t('runs.unnamed'),
        sub: t(statusKey(r, uploadOf(r.id)?.state)),
        href: '/runs',
        icon: 'history',
      });
    }
    out.push({ id: 'act-connect', group: t('cmd.g.actions'), label: t('action.connectEngine'), href: '/engines#connect', icon: 'plus' });
    out.push({ id: 'act-invite', group: t('cmd.g.actions'), label: t('action.invite'), href: '/team', icon: 'team' });
    return out;
  }, [view, t, uploadOf]);

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows.filter((r) => r.group === t('cmd.g.pages') || r.group === t('cmd.g.actions'));
    const keywordHit = (r: Row) =>
      ALL_NAV.find((n) => n.href === r.href)?.keywords?.some((k) => k.toLowerCase().includes(q)) ?? false;
    return rows
      .filter((r) => r.label.toLowerCase().includes(q) || r.sub?.toLowerCase().includes(q) || keywordHit(r))
      .slice(0, MAX_RESULTS);
  }, [rows, query, t]);

  useEffect(() => setCursor(0), [query]);

  useEffect(() => {
    if (open) setQuery('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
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
            aria-label={t('action.close')}
            onClick={onClose}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={T.med}
            className="scrim-dialog fixed inset-0 cursor-default"
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label={t('action.search')}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 14, scale: 0.99 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
            transition={T.swap}
            className="sheet relative z-10 w-full max-w-[560px] overflow-hidden rounded-card"
          >
            <div className="flex items-center gap-3 border-b border-ink-900/[0.07] px-4">
              <Icon name="search" size={16} className="shrink-0 text-ink-600" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('cmd.placeholder')}
                aria-label={t('action.search')}
                className="h-[52px] w-full border-0 bg-transparent text-body text-ink-900 outline-none placeholder:text-ink-500"
              />
              <kbd className="ltr-num shrink-0 rounded-sm border border-ink-900/10 bg-white/70 px-[5px] py-px font-mono text-mono-xs text-ink-600">
                esc
              </kbd>
            </div>

            <div ref={list} className="max-h-[46vh] overflow-y-auto p-2">
              {results.length === 0 ? <p className="px-3 py-8 text-center text-body text-ink-600">{t('cmd.empty')}</p> : null}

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
                        on ? 'bg-white/90 shadow-hair' : 'hover:bg-white/60',
                      )}
                    >
                      <Icon name={r.icon} size={15} className="shrink-0 text-ink-600" />
                      <span dir="auto" className="min-w-0 flex-1 truncate text-body text-ink-900 align-page">{r.label}</span>
                      {r.sub ? <span className="shrink-0 truncate font-mono text-mono-sm text-ink-600">{r.sub}</span> : null}
                      {on ? <Icon name="arrow-right" size={12} className="shrink-0 text-ink-600 rtl:rotate-180" /> : null}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="border-t border-ink-900/[0.07] px-4 py-2 font-mono text-mono-sm text-ink-600">{t('cmd.hint')}</div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  );
}
