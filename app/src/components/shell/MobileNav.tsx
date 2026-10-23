'use client';

import { motion } from 'framer-motion';
import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/cn';
import { T } from '@/lib/motion';
import { MOBILE_NAV, isActive } from '@/lib/nav';
import { useT } from '@/lib/prefs';
import { useView } from '@/lib/workspace/provider';
import { useReduce } from '@/components/motion/reduce';
import { Icon } from '@/components/ui/Icon';

/**
 * The workspace group on small screens — five destinations, the rest one ⌘K
 * away. A floating glass dock rather than a bar glued to the bottom edge, so
 * the cloud field stays visible under it.
 */
export function MobileNav() {
  const pathname = usePathname();
  const view = useView();
  const reduce = useReduce();
  const t = useT();

  return (
    <nav
      aria-label={t('a11y.navigate')}
      className="no-print fixed inset-x-3 bottom-3 z-30 lg:hidden"
      style={{ paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      <div className="sheet flex rounded-shell p-1 shadow-pop">
        {MOBILE_NAV.map((item) => {
          const on = isActive(pathname, item);
          const badge = view.counts[item.href] ?? 0;
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={on ? 'page' : undefined}
              className={cn(
                'relative flex flex-1 flex-col items-center gap-1 rounded-card py-[8px] transition-colors duration-150 ease-brand',
                on ? 'text-ink-900' : 'text-ink-500',
              )}
            >
              {on ? (
                reduce ? (
                  <span className="absolute inset-0 rounded-card bg-white/85 shadow-hair" />
                ) : (
                  <motion.span layoutId="mobile-rail" transition={T.med} className="absolute inset-0 rounded-card bg-white/85 shadow-hair" />
                )
              ) : null}
              <span className="relative">
                <Icon name={item.icon} size={18} strokeWidth={on ? 2 : 1.6} className={on ? 'text-brand-600' : undefined} />
                {badge > 0 ? (
                  <span className="absolute -end-2 -top-1 grid h-[14px] min-w-[14px] place-items-center rounded-full bg-critical-ink px-[3px] font-mono text-[8.5px] font-semibold leading-none text-white">
                    {badge > 9 ? '9+' : badge}
                  </span>
                ) : null}
              </span>
              <span className="relative font-mono text-mono-xs font-semibold uppercase tracking-caps">{t(item.labelKey)}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
