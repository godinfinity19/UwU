'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type ReactNode } from 'react';

import { processLatest } from '@/app/(dashboard)/pipeline/actions';
import { cn } from '@/lib/cn';
import { useT } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import { Button, ButtonLink } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';

/**
 * One page header for every route. Generic on purpose — it is why twenty-odd
 * screens read as the same product instead of twenty screens that happen to
 * share a sidebar.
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
    <header className={cn('flex flex-wrap items-start gap-4', className)}>
      <div className="min-w-0 flex-1">
        {back ? (
          <Link
            href={back.href}
            className="mb-2 inline-flex items-center gap-[6px] font-mono text-mono-sm tracking-caps text-ink-500 transition-colors duration-150 ease-brand hover:text-ink-900"
          >
            {/* a chevron is a physical glyph, so it is rotated for RTL rather
                than swapped for a different icon */}
            <Icon name="chevron-left" size={12} strokeWidth={2} className="rtl:rotate-180" />
            {back.label}
          </Link>
        ) : eyebrow ? (
          <p className="eyebrow mb-2">{eyebrow}</p>
        ) : null}
        <h1 className="text-page font-semibold">{title}</h1>
        {lede ? <p className="mt-2 max-w-prose text-body leading-relaxed text-ink-500">{lede}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/**
 * The two production actions.
 *
 * R4: when n8n is down the primary button changes **identity** rather than
 * greying out. A disabled control with no explanation is the most frustrating
 * thing in software; a button that says "Connect n8n" and goes there is the
 * same pixel doing a useful job.
 *
 * ⚠️ The design source shipped this MISLABELLED: the primary button read
 * "عالِج آخر فيديو" (process the latest video) and called `openOverlay({ kind:
 * 'manualUrl' })` — exactly what its own secondary button does. So the two
 * buttons were the same action under different names, and `processLatest`, the
 * one that asks the resolver for the channel's newest landscape upload, was
 * reachable from nowhere in the entire new chrome. It now does what it says.
 */
export function ProductionActions() {
  const { view, openOverlay, toast } = useStudio();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const t = useT();
  const { primaryAction } = view.automation;

  const runProcessLatest = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    const res = await processLatest(null, new FormData());
    setBusy(false);
    // The action's own message: it distinguishes "started" from "the newest video
    // is vertical" from "already cut". A fixed success string would erase that.
    toast(res?.ok ? 'ok' : 'bad', res?.message ?? 'تعذّر بدء التشغيل.');
    if (res?.ok) router.refresh();
  };

  return (
    <>
      {primaryAction.repair ? (
        <ButtonLink
          href={primaryAction.href}
          variant="solid"
          icon="link"
          className="border-warning-ink bg-warning-ink text-white hover:bg-warning-ink/90"
        >
          {t(primaryAction.labelKey)}
        </ButtonLink>
      ) : (
        <Button variant="solid" icon="wand" disabled={busy} onClick={runProcessLatest}>
          {busy ? t('action.saving') : t(primaryAction.labelKey)}
        </Button>
      )}
      <Button variant="outline" icon="link" onClick={() => openOverlay({ kind: 'manualUrl' })}>
        {t('action.pasteLink')}
      </Button>
    </>
  );
}
