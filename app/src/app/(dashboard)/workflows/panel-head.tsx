import type { ReactNode } from 'react';

import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * A panel's head on a workflow's own page: its icon in the tile the page's platform colours (`.platform-tile`, which
 * reads the colours `PlatformTheme` sets, so it glides with the page's), its title, and the line under it that says
 * what the panel is for. What a panel offers beside its title, a state or a control, goes in `children`, at the end.
 */
export function PanelHead({
  icon,
  title,
  sub,
  id,
  children,
}: {
  icon: IconName;
  title: string;
  sub?: string;
  id?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-start gap-x-3.5 gap-y-2">
      <span aria-hidden className="platform-tile grid size-11 shrink-0 place-items-center rounded-xl">
        <Icon name={icon} size={18} />
      </span>
      <div className="min-w-[min(100%,12rem)] flex-1 self-center">
        <h2 id={id} className="text-card font-semibold text-ink-900">
          {title}
        </h2>
        {sub ? <p className="mt-0.5 max-w-prose text-sm leading-relaxed text-ink-600">{sub}</p> : null}
      </div>
      {children ? <div className="flex shrink-0 items-center gap-2 self-center">{children}</div> : null}
    </div>
  );
}
