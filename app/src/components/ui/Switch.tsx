'use client';

import type { CSSProperties, InputHTMLAttributes } from 'react';

import { cn } from '@/lib/cn';

type SwitchProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'role' | 'checked' | 'onChange'> & {
  readonly checked: boolean;
  readonly onCheckedChange: (next: boolean) => void;
  /** the track's colour when on: a platform's own ink in the publish window (ADR-117); ink otherwise */
  readonly onColor?: string;
};

/**
 * An on/off control: a native checkbox with the switch role (`.switch` in `globals.css`), so it keeps its keyboard
 * (Space), its label and its form value, and high contrast draws it as a checkbox. Name it with a `<label>`, never
 * with `aria-label` while its words are on screen (WCAG 2.5.3).
 */
export function Switch({ checked, onCheckedChange, onColor, className, style, ...rest }: SwitchProps) {
  const tinted: CSSProperties | undefined = onColor ? ({ ...style, '--switch-on': onColor } as CSSProperties) : style;
  return (
    <input
      {...rest}
      type="checkbox"
      role="switch"
      checked={checked}
      onChange={(event) => onCheckedChange(event.target.checked)}
      className={cn('switch', className)}
      style={tinted}
    />
  );
}
