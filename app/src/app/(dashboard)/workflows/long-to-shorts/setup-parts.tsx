import { cn } from '@/lib/cn';
import { Icon, type IconName } from '@/components/ui/Icon';

import type { RunPublishing } from '../publish-actions';
import type { SetupDraft } from './setup-model';

/**
 * ── What the setup window's steps share ─────────────────────────────────────
 *
 * The types a step reads the draft and the accounts through, and the small
 * parts the steps are drawn from. The steps themselves are `setup-steps.tsx`
 * (the mode, the source, the processing), `setup-publishing-step.tsx` and
 * `setup-review-step.tsx`; none of them reads another.
 */

export type Account = RunPublishing['accounts'][number];

/** The organization's publishing accounts, as the window knows them: being read, read, or not readable just now. */
export type AccountsState = { readonly state: 'reading' } | { readonly state: 'read'; readonly accounts: readonly Account[] } | { readonly state: 'unread' };

/** A step says what changed; the window owns the draft. */
export type Change = (patch: Partial<SetupDraft>) => void;

export const TILE = 'glass-tile flex h-full flex-col gap-2 rounded-in p-4';
/** A chosen tile is marked by its edge, never by a fill. */
export const CHOSEN = 'border-brand-500 ring-1 ring-brand-500/40';
export const ROW = 'border-t border-ink-900/[0.06] py-3 first:border-t-0 first:pt-0';

/** An account as a person reads it: an Instagram account by its handle, a Page by its name. */
export function accountName(account: Account): string {
  return account.platform === 'instagram' && account.handle ? `@${account.handle}` : account.name;
}

export function TileIcon({ name, muted = false }: { name: IconName; muted?: boolean }) {
  return (
    <span aria-hidden className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-in border border-ink-150 bg-white/70', muted ? 'text-ink-500' : 'text-ink-700')}>
      <Icon name={name} size={16} />
    </span>
  );
}
