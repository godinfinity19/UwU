import Link from 'next/link';

import { cn } from '@/lib/cn';
import { Icon } from '@/components/ui/Icon';

import type { SiteHref } from './content';

/** "Learn more" onward to a page of its own — the landing's sections each end in one (ADR-084). */
export function MoreLink({ href, children, className }: { href: SiteHref; children: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        'group/more inline-flex items-center gap-1.5 rounded-full text-body font-semibold text-brand-700 transition-colors duration-150 ease-brand hover:text-brand-800',
        className,
      )}
    >
      {children}
      <Icon
        name="arrow-right"
        size={15}
        className="transition-transform duration-240 ease-brand group-hover/more:translate-x-1 rtl:-scale-x-100 rtl:group-hover/more:-translate-x-1"
      />
    </Link>
  );
}
