'use client';

import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

import { cn } from '@/lib/cn';
import { Icon, type IconName } from '@/components/ui/Icon';

type Variant = 'solid' | 'outline' | 'ghost' | 'onInk' | 'onInkSolid' | 'danger';
type Size = 'lg' | 'md' | 'sm' | 'xs';

const base =
  'relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full border font-medium transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-brand disabled:pointer-events-none disabled:opacity-45';

const sizes: Record<Size, string> = {
  /** the first screen's two actions — the only place a control is this large */
  lg: 'h-[48px] px-6 text-sub font-semibold',
  md: 'h-[38px] px-5 text-body',
  sm: 'h-[30px] px-3 text-sm',
  xs: 'h-[26px] px-3 text-mono-lg font-mono tracking-wide uppercase',
};

/* Liquid Glass (ADR-060). `solid` is the ONE filled control and it is the
   accent — brand-600 rather than brand-500 because white text on #E04F26 is
   3.9:1 and fails AA at this size (#BE3D18 is 5.3:1). `outline` is the glass
   capsule: a translucent pane with a light hairline and a blur, which is what
   every secondary action in the product wears. Presses scale down instead of
   translating — a control that sinks under the finger is the one motion the
   system keeps when everything else is still. */
const variants: Record<Variant, string> = {
  solid:
    'border-transparent bg-brand-600 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.28)] hover:bg-brand-700 active:scale-[0.97]',
  outline:
    'border-white/70 bg-white/55 text-ink-700 shadow-hair backdrop-blur-glass hover:bg-white/75 hover:text-ink-900 active:scale-[0.97]',
  ghost: 'border-transparent bg-transparent text-ink-700 hover:bg-white/60 hover:text-ink-900 active:scale-[0.97]',
  onInk: 'border-white/20 bg-white/10 text-white backdrop-blur-glass hover:border-white/35 hover:bg-white/[0.18] active:scale-[0.97]',
  onInkSolid: 'border-white bg-white font-semibold text-ink-900 hover:bg-ink-50 active:scale-[0.97]',
  danger: 'border-critical-line bg-critical-wash/80 text-critical-ink hover:border-critical-ink/40 active:scale-[0.97]',
};

type Common = {
  variant?: Variant;
  size?: Size;
  icon?: IconName;
  iconAfter?: IconName;
  className?: string;
  children?: ReactNode;
};

export function Button({
  variant = 'outline',
  size = 'md',
  icon,
  iconAfter,
  className,
  children,
  ...rest
}: Common & ButtonHTMLAttributes<HTMLButtonElement>) {
  const iconSize = size === 'lg' ? 17 : size === 'md' ? 15 : 13;
  return (
    <button type="button" className={cn(base, sizes[size], variants[variant], className)} {...rest}>
      {icon ? <Icon name={icon} size={iconSize} /> : null}
      {children}
      {iconAfter ? <Icon name={iconAfter} size={iconSize} /> : null}
    </button>
  );
}

export function ButtonLink({
  href,
  variant = 'outline',
  size = 'md',
  icon,
  iconAfter,
  className,
  children,
  ariaLabel,
}: Common & { href: string; ariaLabel?: string }) {
  const iconSize = size === 'lg' ? 17 : size === 'md' ? 15 : 13;
  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      className={cn(base, sizes[size], variants[variant], className)}
    >
      {icon ? <Icon name={icon} size={iconSize} /> : null}
      {children}
      {iconAfter ? <Icon name={iconAfter} size={iconSize} /> : null}
    </Link>
  );
}

/**
 * square icon-only control — topbar, carousel, modal close. Takes a `ref`
 * (React 19 passes it as a prop) so a popover can hand focus back to it.
 */
export function IconButton({
  name,
  label,
  size = 34,
  tone = 'paper',
  className,
  badge,
  ref,
  ...rest
}: {
  name: IconName;
  label: string;
  size?: number;
  tone?: 'paper' | 'ink';
  className?: string;
  badge?: number;
  ref?: Ref<HTMLButtonElement>;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      style={{ width: size, height: size }}
      className={cn(
        'relative grid shrink-0 place-items-center rounded-in border transition-[background-color,border-color,color,transform] duration-150 ease-brand',
        tone === 'paper'
          ? 'border-white/70 bg-white/55 text-ink-600 shadow-hair backdrop-blur-glass hover:bg-white/80 hover:text-ink-900 active:scale-[0.96]'
          : 'border-white/20 bg-white/10 text-white/80 backdrop-blur-glass hover:border-white/40 hover:text-white active:scale-[0.96]',
        className,
      )}
      {...rest}
    >
      <Icon name={name} size={16} />
      {badge && badge > 0 ? (
        <span className="absolute -right-px -top-px grid h-[15px] min-w-[15px] place-items-center rounded-full border border-white bg-critical-ink px-[3px] font-mono text-[8.5px] font-semibold leading-none text-white tabular-nums">
          {badge > 9 ? '9+' : badge}
        </span>
      ) : null}
    </button>
  );
}
