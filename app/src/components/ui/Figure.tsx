import { Icon, type IconName } from '@/components/ui/Icon';

/**
 * One figure at the top of a page: what it counts, and the count. A list item,
 * so a row of them is a list a screen reader can count; the value keeps its
 * digits in step (`tnum`) because it changes while the page is open.
 */
export function Figure({ icon, label, value }: { icon: IconName; label: string; value: string }) {
  return (
    <li className="surface-card flex min-h-[88px] items-center gap-3 rounded-card p-4 shadow-hair">
      <span aria-hidden className="grid h-10 w-10 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70 text-ink-700">
        <Icon name={icon} size={18} />
      </span>
      <span className="min-w-0">
        <span className="block text-xs font-medium text-ink-600">{label}</span>
        <span className="tnum mt-0.5 block text-tile font-semibold text-ink-900">{value}</span>
      </span>
    </li>
  );
}
