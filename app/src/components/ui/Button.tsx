'use client';

import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

import { cn } from '@/lib/cn';
import { Icon, type IconName } from '@/components/ui/Icon';

type Variant = 'solid' | 'outline' | 'ghost' | 'onInk' | 'onInkSolid' | 'danger';
type Size = 'md' | 'sm' | 'xs';

const base =
  'relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-full border font-medium transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-brand disabled:pointer-events-none disabled:opacity-45';

const sizes: Record<Size, string> = {
  md: 'h-[38px] px-5 text-body',
  sm: 'h-[30px] px-3 text-sm',
  xs: 'h-[26px] px-3 text-mono-lg font-mono tracking-wide uppercase',
};

const variants: Record<Variant, string> = {
  solid: 'border-ink-900 bg-ink-900 text-white hover:-translate-y-px hover:bg-ink-800 hover:shadow-card active:translate-y-0',
  outline: 'border-ink-200 bg-white/70 text-ink-700 hover:-translate-y-px hover:border-ink-300 hover:text-ink-900 hover:shadow-hair active:translate-y-0',
  ghost: 'border-transparent bg-transparent text-ink-500 hover:bg-ink-100 hover:text-ink-900',
  onInk: 'border-white/20 bg-white/10 text-white hover:-translate-y-px hover:border-white/35 hover:bg-white/[0.18] active:translate-y-0',
  onInkSolid: 'border-white bg-white font-semibold text-ink-900 hover:-translate-y-px hover:bg-ink-50 active:translate-y-0',
  danger: 'border-critical-line bg-critical-wash text-critical-ink hover:-translate-y-px hover:border-critical-ink/40 active:translate-y-0',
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
  const iconSize = size === 'md' ? 15 : 13;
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
  const iconSize = size === 'md' ? 15 : 13;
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

/** square icon-only control — topbar, carousel, modal close */
export function IconButton({
  name,
  label,
  size = 34,
  tone = 'paper',
  className,
  badge,
  ...rest
}: {
  name: IconName;
  label: string;
  size?: number;
  tone?: 'paper' | 'ink';
  className?: string;
  badge?: number;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      style={{ width: size, height: size }}
      className={cn(
        'relative grid shrink-0 place-items-center rounded-in border transition-[background-color,border-color,color,transform] duration-150 ease-brand',
        tone === 'paper'
          ? 'border-ink-200 bg-white text-ink-500 hover:-translate-y-px hover:border-ink-300 hover:text-ink-900'
          : 'border-white/20 bg-white/10 text-white/80 hover:-translate-y-px hover:border-white/40 hover:text-white',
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
