import Link from 'next/link';
import type { ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { Icon } from '@/components/ui/Icon';

/**
 * One page header for every route. Generic on purpose — it is why every screen
 * reads as the same product instead of a set of screens that share a sidebar.
 * Server-renderable: no hooks, so pages can pass already-translated strings.
 */
export function PageHeader({
  title,
  lede,
  back,
  eyebrow,
  actions,
  className,
}: {
  title: string;
  lede?: string;
  eyebrow?: string;
  back?: { href: string; label: string };
  actions?: ReactNode;
  className?: string;
}) {
  return (
    <header className={cn('flex flex-wrap items-end gap-3', className)}>
      <div className="min-w-0 flex-1">
        {back ? (
          <Link
            href={back.href}
            className="mb-1 inline-flex items-center gap-[6px] font-mono text-mono-sm tracking-caps text-ink-500 transition-colors duration-150 ease-brand hover:text-ink-900"
          >
            <Icon name="chevron-left" size={12} strokeWidth={2} className="rtl:rotate-180" />
            {back.label}
          </Link>
        ) : eyebrow ? (
          <p className="eyebrow mb-1">{eyebrow}</p>
        ) : null}
        <h1 className="text-page font-semibold tracking-tight text-ink-900">{title}</h1>
        {lede ? <p className="mt-1 max-w-prose text-body leading-relaxed text-ink-500">{lede}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}
