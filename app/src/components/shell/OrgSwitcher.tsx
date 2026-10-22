'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useRef, useState, useTransition } from 'react';

import { cn } from '@/lib/cn';
import { createOrg, switchOrg } from '@/lib/org/actions';
import type { MemberRole, OrgSummary } from '@/lib/org/types';
import { Icon } from '@/components/ui/Icon';
import { EASE } from '@/lib/motion';

/**
 * The organization switcher — the topbar's identity control.
 *
 * ## What changed conceptually
 *
 * The avatar that used to live here was the *person*. It is now the *tenant*,
 * and the person moved to the sidebar. That split is the whole point of the
 * feature: one login, several agencies, and at any moment the header answers
 * "which workspace am I looking at" rather than "who am I" — because the second
 * question never changes during a session and the first one now can.
 *
 * ## Why the selection is safe to keep in a cookie
 *
 * It is an INDEX, not a claim. `getActiveOrg()` reads the cookie and then picks
 * from the caller's membership list with `find` — an org the database does not
 * already say you belong to cannot be selected, so a forged or stale value falls
 * back to your default rather than granting anything. That is what allows the
 * cookie to share the session's zone-wide `Domain` without being signed.
 *
 * ## Roles are shown, and ARE enforced by the database
 *
 * The pill next to each org is real state from `memberships.role`; the server
 * actions check it, and since migration 0014 the row-level policies check it
 * again. `can_write_org(org_id)` gates every write on every org-scoped table, so
 * the pill is describing a rule Postgres holds rather than one the UI is politely
 * observing.
 */

const ROLE_LABEL: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
};

export function OrgSwitcher({ active, orgs }: { active: OrgSummary; orgs: OrgSummary[] }) {
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) {
        setOpen(false);
        setCreating(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setCreating(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function pick(id: string) {
    if (id === active.id) {
      setOpen(false);
      return;
    }
    setError(null);
    start(async () => {
      const res = await switchOrg(id);
      if (!res.ok) setError(res.message);
      else setOpen(false);
    });
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={`Current organization: ${active.name}`}
        className="flex items-center gap-2 rounded-in border border-ink-200 bg-white/70 py-[3px] pe-2 ps-[3px] transition-colors duration-150 ease-brand hover:border-ink-300"
      >
        <OrgMark org={active} size={26} />
        <span className="hidden max-w-[120px] truncate text-xs font-medium text-ink-900 sm:block">
          {active.name}
        </span>
        <Icon name="chevron-down" size={12} className="text-ink-500" />
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -4, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98 }}
            transition={{ duration: 0.16, ease: EASE }}
            className="absolute end-0 top-full z-50 mt-1 w-[286px] rounded-card border border-ink-150 bg-white p-2 shadow-pop"
          >
            <p className="eyebrow px-2 pb-1 pt-1">Organizations</p>

            <div className="flex max-h-[240px] flex-col gap-px overflow-y-auto">
              {orgs.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="menuitemradio"
                  aria-checked={o.id === active.id}
                  disabled={pending}
                  onClick={() => pick(o.id)}
                  className={cn(
                    'flex items-center gap-[10px] rounded-in px-2 py-[7px] text-start transition-colors duration-150 ease-brand disabled:opacity-60',
                    o.id === active.id ? 'bg-ink-100' : 'hover:bg-ink-50',
                  )}
                >
                  <OrgMark org={o} size={28} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-body font-medium text-ink-900">{o.name}</span>
                    <span className="ltr-num block truncate font-mono text-mono-sm text-ink-500">
                      @{o.slug} · {o.memberCount} {o.memberCount === 1 ? 'member' : 'members'}
                    </span>
                  </span>
                  <span className="shrink-0 rounded-full bg-ink-100 px-[7px] py-[1px] font-mono text-mono-xs text-ink-600">
                    {ROLE_LABEL[o.role]}
                  </span>
                  {o.id === active.id ? (
                    <Icon name="check" size={13} className="shrink-0 text-brand-600" />
                  ) : null}
                </button>
              ))}
            </div>

            {error ? (
              <p className="mt-1 rounded-in bg-critical-wash px-2 py-[6px] text-xs text-critical-ink">
                {error}
              </p>
            ) : null}

            <div className="my-1 h-px bg-ink-150" />

            {creating ? (
              <CreateForm
                onDone={(msg) => {
                  if (msg) setError(msg);
                  else {
                    setCreating(false);
                    setOpen(false);
                  }
                }}
                onCancel={() => setCreating(false)}
              />
            ) : (
              <>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => setCreating(true)}
                  className="flex w-full items-center gap-2 rounded-in px-2 py-[7px] text-body text-ink-600 transition-colors duration-150 ease-brand hover:bg-ink-50 hover:text-ink-900"
                >
                  <Icon name="plus" size={14} /> Create new organization
                </button>
                <Link
                  href="/team"
                  role="menuitem"
                  onClick={() => setOpen(false)}
                  className="flex w-full items-center gap-2 rounded-in px-2 py-[7px] text-body text-ink-600 transition-colors duration-150 ease-brand hover:bg-ink-50 hover:text-ink-900"
                >
                  <Icon name="team" size={14} /> Members & invitations
                </Link>
              </>
            )}
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function CreateForm({
  onDone,
  onCancel,
}: {
  onDone: (error: string | null) => void;
  onCancel: () => void;
}) {
  const [pending, start] = useTransition();

  return (
    <form
      className="flex flex-col gap-2 p-1"
      action={(fd) =>
        start(async () => {
          const res = await createOrg(fd);
          onDone(res.ok ? null : res.message);
        })
      }
    >
      <label className="flex flex-col gap-1">
        <span className="eyebrow">Organization name</span>
        <input
          name="name"
          required
          minLength={2}
          maxLength={80}
          placeholder="Acme Studio"
          className="h-[34px] rounded-in border border-ink-200 bg-white px-2 text-body outline-none focus:border-brand-500"
        />
      </label>
      <label className="flex flex-col gap-1">
        <span className="eyebrow">Slug (optional)</span>
        <input
          name="slug"
          dir="ltr"
          pattern="[a-z0-9][a-z0-9\-]{1,38}[a-z0-9]"
          placeholder="acme-studio"
          className="ltr-num h-[34px] rounded-in border border-ink-200 bg-white px-2 font-mono text-mono-lg outline-none focus:border-brand-500"
        />
      </label>
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="h-[32px] flex-1 rounded-in bg-ink-900 text-xs font-medium text-white transition-opacity duration-150 disabled:opacity-60"
        >
          {pending ? 'Creating…' : 'Create'}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="h-[32px] rounded-in border border-ink-200 px-3 text-xs text-ink-600 transition-colors duration-150 hover:bg-ink-50"
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * An agency's mark: its image when it has one, otherwise the first letter of its
 * name on a tint derived from the slug.
 *
 * The tint is HASHED, not random and not stored — so it is stable across
 * reloads, across devices and across users without a column to keep in sync, and
 * two agencies are told apart at a glance before either uploads a logo.
 */
export function OrgMark({ org, size = 28 }: { org: OrgSummary; size?: number }) {
  if (org.avatarUrl) {
    return (
      // reason: an arbitrary remote logo URL — next/image needs every host allow-listed up front.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={org.avatarUrl}
        alt=""
        width={size}
        height={size}
        className="shrink-0 rounded-md object-cover"
        style={{ width: size, height: size }}
      />
    );
  }

  let h = 0;
  for (const ch of org.slug || org.id) h = (h * 31 + ch.charCodeAt(0)) % 360;

  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-md font-semibold text-white"
      style={{
        width: size,
        height: size,
        fontSize: Math.round(size * 0.42),
        backgroundColor: `hsl(${h} 42% 34%)`,
      }}
    >
      {(org.name.trim()[0] ?? '?').toUpperCase()}
    </span>
  );
}
