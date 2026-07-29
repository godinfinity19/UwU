/* GuardRefusal — renders a refused guard verdict.
 *
 * Extracted from the transplant's reference tier (components/logic/Panels.tsx) rather than landing
 * that file. It is a leaf presentational atom: it takes props and renders, reads
 * no seed data, and replaces nothing this project already has. Landing the whole
 * source file would have brought a dozen prototype panels whose names shadow real
 * subsystems here (ReconcilerPanel, TokenRenewalPanel, ClaimNotice), which is the
 * confusion the do-not-copy rule exists to prevent.
 */
import Link from 'next/link';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { Icon } from '@/components/ui/Icon';
import { capability } from '@/lib/_demo/capability';
import type { GuardVerdict } from '@/lib/_demo/derive';

export function GuardRefusal({ verdict, className }: { verdict: GuardVerdict; className?: string }) {
  const t = useT();
  if (verdict.allowed) return null;

  return (
    <div
      role="status"
      className={cn('flex flex-col gap-3 rounded-lg border border-ink-200 bg-ink-50 p-4', className)}
    >
      <div className="flex items-start gap-3">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-in border border-ink-200 bg-white text-ink-700">
          <Icon name="shield" size={16} />
        </span>
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-body font-semibold text-ink-900">
            {t('logic.refused')}
            <span className="eyebrow">{t('logic.notAnError')}</span>
          </p>
          <p className="mt-1 text-body leading-relaxed text-ink-700">{t(verdict.reasonKey, verdict.params)}</p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2 ps-10">
        <span className="text-xs text-ink-500">{t('logic.responsibleRule')}</span>
        <Link
          href={verdict.causeHref}
          className="inline-flex items-center gap-[6px] rounded-sm border border-ink-200 bg-white px-2 py-[3px] text-xs font-medium text-ink-900 transition-colors duration-150 ease-brand hover:border-ink-300"
        >
          <Icon name="sliders" size={12} />
          {t(verdict.causeLabelKey)}
        </Link>
      </div>

      {verdict.notEnforced ? (
        <p className="ms-10 flex items-start gap-2 rounded-in border border-warning-line bg-warning-wash/70 px-3 py-2 text-xs leading-relaxed text-warning-ink">
          <Icon name="alert" size={13} className="mt-[2px] shrink-0" />
          <span>
            <strong className="font-semibold">{t('cap.notEnforced')}</strong> {capability(verdict.notEnforced).note}
          </span>
        </p>
      ) : null}
    </div>
  );
}
