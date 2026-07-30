'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { ALL_NAV, isActive } from '@/lib/nav';
import { useT } from '@/lib/prefs';
import { useView } from '@/lib/studio/provider';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * Five destinations on small screens, chosen by frequency rather than by
 * mirroring the rail. A phone bar that tries to carry all seventeen items ends
 * up carrying none of them legibly, and the other twelve are one ⌘K away.
 */
const PHONE = ['/overview', '/pipeline', '/calendar', '/content', '/connections'];

export function MobileNav() {
  const pathname = usePathname();
  const view = useView();
  const reduce = useReduce();
  const t = useT();

  const items = PHONE.map((href) => ALL_NAV.find((i) => i.href === href)).filter(
    (i): i is NonNullable<typeof i> => i !== undefined,
  );

  const badges: Record<string, number> = {
    '/pipeline': view.clips.counts.draft,
    '/calendar': view.publishing.overdue.length,
    '/connections': view.connections.blocked.length,
  };

  return (
    <nav
      aria-label={t('a11y.navigate')}
      className="no-print sticky bottom-0 z-30 flex border-t border-ink-150 bg-paper/95 backdrop-blur-[10px] lg:hidden"
    >
      {items.map((item) => {
        const on = isActive(pathname, item);
        const badge = badges[item.href] ?? 0;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={on ? 'page' : undefined}
            className={cn(
              'relative flex flex-1 flex-col items-center gap-1 py-[9px] transition-colors duration-150 ease-brand',
              on ? 'text-ink-900' : 'text-ink-500',
            )}
          >
            {on ? (
              reduce ? (
                <span className="absolute inset-x-5 top-0 h-hair rounded-full bg-brand-500" />
              ) : (
                <motion.span
                  layoutId="mobile-rail"
                  transition={T.med}
                  className="absolute inset-x-5 top-0 h-hair rounded-full bg-brand-500"
                />
              )
            ) : null}
            <span className="relative">
              <Icon name={item.icon} size={18} />
              {badge > 0 ? (
                <span className="absolute -end-[6px] -top-[3px] grid h-[13px] min-w-[13px] place-items-center rounded-full bg-brand-600 px-[3px] font-mono text-[8px] font-semibold leading-none text-white tabular-nums">
                  {badge > 9 ? '9+' : badge}
                </span>
              ) : null}
            </span>
            <span className="text-[9.5px] leading-none">{t(item.labelKey)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
