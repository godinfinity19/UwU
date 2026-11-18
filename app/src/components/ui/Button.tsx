'use client';

import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode, Ref } from 'react';

import { cn } from '@/lib/cn';
import { Icon, type IconName } from '@/components/ui/Icon';

type Variant = 'solid' | 'ink' | 'platform' | 'outline' | 'paper' | 'ghost' | 'onInk' | 'onInkSolid' | 'danger';
type Size = 'xl' | 'lg' | 'md' | 'sm' | 'xs';
/** `capsule` everywhere; `tile` is a workflow page's rounded rectangle, after the owner's frame-14 design. */
type Shape = 'capsule' | 'tile';

const base =
  'relative inline-flex select-none items-center justify-center gap-2 whitespace-nowrap border font-medium transition-[background-color,border-color,color,transform,box-shadow] duration-150 ease-brand disabled:pointer-events-none disabled:opacity-45';

const shapes: Record<Shape, string> = { capsule: 'rounded-full', tile: 'rounded-in' };

const sizes: Record<Size, string> = {
  /** a workflow page's one action, the height of its tall field */
  xl: 'h-14 px-7 text-sub font-semibold',
  /** the first screen's two actions — the only place a control is this large */
  lg: 'h-[48px] px-6 text-sub font-semibold',
  md: 'h-[38px] px-5 text-body',
  sm: 'h-[30px] px-3 text-sm',
  xs: 'h-[26px] px-3 text-mono-lg font-mono tracking-wide uppercase',
};

/* Liquid Glass (ADR-060). `solid` is the ONE filled control and it is the
   accent: the logo's living gradient (`.brand-fill`, ADR-090, ADR-093) with ink
   words on it, 10:1 or better on every stop, and a deeper salmon laid over it on hover. `outline` is the glass
   capsule: a translucent pane with a light hairline and a blur, which is what
   every secondary action in the product wears. Presses scale down instead of
   translating — a control that sinks under the finger is the one motion the
   system keeps when everything else is still. */
const variants: Record<Variant, string> = {
  solid:
    'brand-fill border-transparent active:scale-[0.97]',
  /* the ink capsule — a workflow page's one action, after the owner's frame-14 design (2026-11-16):
     white words on the ink, 19:1, where that page's own colour belongs to the platform it shows */
  ink: 'border-transparent bg-ink-900 font-semibold text-white shadow-card hover:bg-ink-700 active:scale-[0.97]',
  /* the ink face inside the shown platform's grade (`.platform-edge`), flat: on a page that wears its platforms
     (ADR-116) the one action carries the platform too, its white words still on ink. Inside a `PlatformTheme` only */
  platform: 'platform-edge border-2 font-semibold text-white hover:[--edge-face:theme(colors.ink.700)] active:scale-[0.97]',
  outline:
    'border-white/70 bg-white/55 text-ink-700 shadow-hair backdrop-blur-glass hover:bg-white/75 hover:text-ink-900 active:scale-[0.97]',
  /* the secondary capsule with no blur, white on an ink hairline: for content that moves (a window's steps slide
     and fade, and nothing that fades may hold glass, ADR-089) */
  paper: 'border-ink-200 bg-white text-ink-800 hover:border-ink-300 hover:text-ink-900 active:scale-[0.97]',
  ghost: 'border-transparent bg-transparent text-ink-700 hover:bg-white/60 hover:text-ink-900 active:scale-[0.97]',
  onInk: 'border-white/20 bg-white/10 text-white backdrop-blur-glass hover:border-white/35 hover:bg-white/[0.18] active:scale-[0.97]',
  onInkSolid: 'border-white bg-white font-semibold text-ink-900 hover:bg-ink-50 active:scale-[0.97]',
  danger: 'border-critical-line bg-critical-wash/80 text-critical-ink hover:border-critical-ink/40 active:scale-[0.97]',
};

type Common = {
  variant?: Variant;
  size?: Size;
  shape?: Shape;
  icon?: IconName;
  iconAfter?: IconName;
  className?: string;
  children?: ReactNode;
};

const iconSizeOf = (size: Size): number => (size === 'xl' || size === 'lg' ? 17 : size === 'md' ? 15 : 13);

export function Button({
  variant = 'outline',
  size = 'md',
  shape = 'capsule',
  icon,
  iconAfter,
  className,
  children,
  ...rest
}: Common & ButtonHTMLAttributes<HTMLButtonElement> & { ref?: Ref<HTMLButtonElement> }) {
  const iconSize = iconSizeOf(size);
  return (
    <button type="button" className={cn(base, shapes[shape], sizes[size], variants[variant], className)} {...rest}>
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
  shape = 'capsule',
  icon,
  iconAfter,
  className,
  children,
  ariaLabel,
}: Common & { href: string; ariaLabel?: string }) {
  const iconSize = iconSizeOf(size);
  return (
    <Link
      href={href}
      aria-label={ariaLabel}
      className={cn(base, shapes[shape], sizes[size], variants[variant], className)}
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
