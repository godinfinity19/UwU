'use client';

import { useEffect, useRef, type ReactNode } from 'react';

import { capability, type CapabilityKey, type CapabilityState } from '@/lib/_demo/capability';
import { cn } from '@/lib/cn';
import { Icon } from '@/components/ui/Icon';

/**
 * The rendering half of the capability registry.
 *
 * A control bound to a `planned` capability cannot render as though it works.
 * That is the point: the honesty is structural, so it survives the next person
 * who copies a card and forgets which half of it was wired.
 *
 * Three presentations, one for each state:
 *   live     → nothing at all. The control is simply the control.
 *   partial  → the control acts, with the gap named next to it.
 *   planned  → the control is inert and its reason replaces the affordance.
 */

const STATE_LABEL: Record<CapabilityState, string> = {
  live: 'شغّال',
  partial: 'جزئي',
  planned: 'مش متنفّذ',
};

const STATE_CLASS: Record<CapabilityState, string> = {
  live: 'border-success-line bg-success-wash text-success-ink',
  partial: 'border-warning-line bg-warning-wash text-warning-ink',
  planned: 'border-dashed border-ink-300 bg-ink-50 text-ink-500',
};

export function CapabilityBadge({ id, className }: { id: CapabilityKey; className?: string }) {
  const cap = capability(id);
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-[5px] rounded-sm border px-2 py-[3px] font-mono text-mono-sm tracking-wide',
        STATE_CLASS[cap.state],
        className,
      )}
    >
      <Icon name={cap.state === 'live' ? 'check' : cap.state === 'partial' ? 'alert' : 'minus'} size={10} strokeWidth={2} />
      {STATE_LABEL[cap.state]}
    </span>
  );
}

/**
 * Wraps a control. When the capability is not live the children are still shown
 * — greying a control out and saying nothing is the behaviour this whole
 * mechanism exists to prevent — but they are made inert and the reason is
 * printed underneath, where the person deciding whether to trust the control is
 * already looking.
 */
export function Capable({
  id,
  children,
  className,
}: {
  id: CapabilityKey;
  children: ReactNode;
  className?: string;
}) {
  const cap = capability(id);
  const inert = cap.state === 'planned';
  const box = useRef<HTMLDivElement>(null);

  /* An inert control must also be unreachable by keyboard, otherwise the one
     person guaranteed to tab into it — someone navigating without a mouse — is
     the one person who never gets told why it does nothing. `inert` is not in
     React 18's prop types, so it is set on the node directly. */
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    if (inert) el.setAttribute('inert', '');
    else el.removeAttribute('inert');
  }, [inert]);

  if (cap.state === 'live') return <>{children}</>;

  return (
    <div className={cn('flex flex-col gap-2', className)}>
      <div ref={box} className={inert ? 'select-none opacity-45' : undefined} aria-disabled={inert || undefined}>
        {children}
      </div>
      <CapabilityNote id={id} />
    </div>
  );
}

/** the reason on its own, for places that lay the control out themselves */
export function CapabilityNote({ id, className }: { id: CapabilityKey; className?: string }) {
  const cap = capability(id);
  if (cap.state === 'live') return null;

  return (
    <p
      className={cn(
        'flex items-start gap-2 rounded-in border px-3 py-2 text-xs leading-relaxed',
        cap.state === 'partial'
          ? 'border-warning-line bg-warning-wash/60 text-warning-ink'
          : 'border-ink-200 bg-ink-50 text-ink-600',
        className,
      )}
    >
      <Icon name={cap.state === 'partial' ? 'alert' : 'info'} size={13} className="mt-[2px] shrink-0" />
      <span>{cap.note}</span>
    </p>
  );
}

/**
 * A whole surface that does not exist yet.
 *
 * Distinct from `Empty`: empty means "nothing here **yet**, and here is how to
 * put something here". This means "this does not work, and pressing things will
 * not change that". Conflating the two sends the reader looking for a button
 * that was never built.
 */
export function NotBuilt({
  id,
  headline,
  children,
}: {
  id: CapabilityKey;
  headline: string;
  children?: ReactNode;
}) {
  const cap = capability(id);
  return (
    <div className="flex flex-1 flex-col items-start gap-3 rounded-card border border-dashed border-ink-300 bg-ink-50/70 p-6">
      <span className="grid h-[36px] w-[36px] place-items-center rounded-in border border-ink-200 bg-white text-ink-500">
        <Icon name="minus" size={17} />
      </span>
      <div>
        <p className="text-sub font-semibold text-ink-900">{headline}</p>
        <p className="mt-1 max-w-prose text-body leading-relaxed text-ink-600">{cap.note}</p>
      </div>
      {children}
    </div>
  );
}
