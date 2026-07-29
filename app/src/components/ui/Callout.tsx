/* Callout — a bordered, toned notice box.
 *
 * Extracted from the transplant's reference tier (components/pages/Bits.tsx) rather than landing
 * that file. It is a leaf presentational atom: it takes props and renders, reads
 * no seed data, and replaces nothing this project already has. Landing the whole
 * source file would have brought a dozen prototype panels whose names shadow real
 * subsystems here (ReconcilerPanel, TokenRenewalPanel, ClaimNotice), which is the
 * confusion the do-not-copy rule exists to prevent.
 */
import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';
import { Icon, type IconName } from '@/components/ui/Icon';

export function Callout({
  icon = 'info',
  tone = 'info',
  title,
  children,
}: {
  icon?: IconName;
  tone?: 'info' | 'warn' | 'ok' | 'bad';
  title?: string;
  children: ReactNode;
}) {
  const map = {
    info: 'border-info-line bg-info-wash text-info-ink',
    warn: 'border-warning-line bg-warning-wash text-warning-ink',
    ok: 'border-success-line bg-success-wash text-success-ink',
    bad: 'border-critical-line bg-critical-wash text-critical-ink',
  } as const;
  return (
    <div className={cn('flex gap-3 rounded-lg border p-4', map[tone])}>
      <Icon name={icon} size={16} className="mt-[2px] shrink-0" />
      <div className="min-w-0 text-body leading-relaxed">
        {title ? <p className="mb-1 font-semibold">{title}</p> : null}
        {children}
      </div>
    </div>
  );
}
