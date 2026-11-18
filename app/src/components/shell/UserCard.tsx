'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState, type CSSProperties } from 'react';

import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import type { MemberRole } from '@/lib/org/types';
import { useT } from '@/lib/prefs';
import { useMenu } from '@/lib/usePopover';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Portal } from '@/components/ui/Portal';
import { useMascot } from '@/components/uwu/useMascot';

/**
 * The person, at the top of the rail: avatar, name, role in this workspace,
 * and the account menu. Sign-out is a real request to the signout route — a
 * client redirect would leave the httpOnly session cookie perfectly valid.
 */

const MENU_WIDTH = 264;
const MENU_GAP = 10;
const VIEWPORT_MARGIN = 12;
const MENU_HEIGHT_ESTIMATE = 330;

const ROLE_ICON: Record<MemberRole, IconName> = { owner: 'shield', admin: 'key', member: 'user', viewer: 'eye' };

function placeMenu(rect: DOMRect): React.CSSProperties {
  const spaceStart = rect.left;
  const openToLeft = spaceStart >= MENU_WIDTH + MENU_GAP + VIEWPORT_MARGIN;
  const left = openToLeft ? rect.left - MENU_WIDTH - MENU_GAP : rect.right + MENU_GAP;
  return {
    position: 'fixed',
    top: Math.max(VIEWPORT_MARGIN, Math.min(rect.top, window.innerHeight - MENU_HEIGHT_ESTIMATE)),
    left: Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN)),
    width: MENU_WIDTH,
    zIndex: 80,
  };
}

export function UserCard({
  userName,
  email,
  handle,
  avatarUrl,
  role,
}: {
  userName: string;
  email: string;
  handle: string | null;
  avatarUrl: string | null;
  role: MemberRole;
}) {
  const t = useT();
  const { flash } = useMascot();

  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const triggerId = useId();

  /*
   * Focus on the first item as it appears, the arrows, Escape and Tab back to
   * the button, a click outside — `useMenu` (CL-71, W-29). It matters most here:
   * the menu is portalled to the end of `<body>`, so a keyboard could not
   * otherwise reach it without tabbing through the whole page.
   */
  const { panelRef, onMenuKey } = useMenu({ open, onClose: () => setOpen(false), trigger });

  const handleSignOut = useCallback(async () => {
    if (signingOut) return;
    setSigningOut(true);
    setOpen(false);
    flash('welcome', 2500, { title: t('acct.signingOut') });
    try {
      const res = await fetch('/api/auth/signout', { method: 'POST', credentials: 'include', cache: 'no-store' });
      const data = (await res.json().catch(() => null)) as { redirectTo?: string } | null;
      window.location.replace(data?.redirectTo || '/login');
    } catch {
      window.location.href = '/api/auth/signout';
    }
  }, [flash, signingOut, t]);

  const place = useCallback(() => {
    if (trigger.current) setRect(trigger.current.getBoundingClientRect());
  }, []);

  useEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, place]);

  const roleLabel = t(`role.${role}`);

  return (
    <>
      <button
        ref={trigger}
        id={triggerId}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn(
          // folded (the rail's `.rail-person`), the plate keeps its face and lets its glass go
          'rail-person glass-tile group/plate flex w-full items-center gap-3 rounded-card p-[10px] text-start',
          'transition-[background-color,box-shadow] duration-240 ease-brand hover:bg-white/80',
        )}
      >
        <PersonMark name={userName} url={avatarUrl} size={38} />
        <span className="rail-label min-w-0 flex-1" style={{ '--i': 1 } as CSSProperties}>
          <span className="block truncate text-body font-semibold leading-tight text-ink-900">{userName}</span>{' '}
          <span className="mt-[2px] flex items-center gap-[6px]">
            <Icon name={ROLE_ICON[role]} size={11} className="shrink-0 text-brand-600" />
            <span className="truncate font-mono text-mono-sm uppercase tracking-caps text-ink-600">{roleLabel}</span>
          </span>
          <span className="sr-only"> — {t('nav.account')}</span>
        </span>
        <span className="rail-label shrink-0" style={{ '--i': 1 } as CSSProperties}>
          <Icon
            name="chevron-down"
            size={12}
            className={cn('text-ink-400 transition-transform duration-240 ease-brand', open && 'rotate-180')}
          />
        </span>
      </button>

      <AnimatePresence>
        {open && rect ? (
          <Portal>
            <motion.div
              ref={panelRef}
              role="menu"
              aria-labelledby={triggerId}
              onKeyDown={onMenuKey}
              initial={{ opacity: 0, x: 10, scale: 0.98 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 8, scale: 0.98 }}
              transition={{ duration: 0.19, ease: EASE }}
              style={placeMenu(rect)}
              className="sheet rounded-card p-2 shadow-pop"
            >
              <div className="flex items-center gap-[10px] px-2 py-2">
                <PersonMark name={userName} url={avatarUrl} size={34} />
                <div className="min-w-0">
                  <p className="truncate text-body font-semibold text-ink-900">{userName}</p>
                  <p className="ltr-num truncate font-mono text-mono-sm text-ink-600">{handle ? `@${handle}` : email}</p>
                </div>
              </div>

              <div role="separator" className="my-1 h-px bg-ink-900/[0.07]" />

              <MenuLink href="/account" icon="user" onGo={() => setOpen(false)}>
                {t('nav.account')}
              </MenuLink>
              <MenuLink href="/billing" icon="credits" onGo={() => setOpen(false)}>
                {t('nav.billing')}
              </MenuLink>
              <MenuLink href="/settings" icon="settings" onGo={() => setOpen(false)}>
                {t('nav.settings')}
              </MenuLink>
              <MenuLink href="/team" icon="team" onGo={() => setOpen(false)}>
                {t('nav.team')}
              </MenuLink>

              <div role="separator" className="my-1 h-px bg-ink-900/[0.07]" />

              <button
                type="button"
                role="menuitem"
                disabled={signingOut}
                onClick={() => void handleSignOut()}
                className="flex w-full items-center gap-2 rounded-in px-2 py-[7px] text-body font-medium text-critical-ink transition-colors duration-150 ease-brand hover:bg-critical-wash disabled:opacity-50"
              >
                <Icon name="logout" size={14} />
                {signingOut ? t('action.working') : t('action.signOut')}
              </button>
            </motion.div>
          </Portal>
        ) : null}
      </AnimatePresence>
    </>
  );
}

export function PersonMark({ name, url, size }: { name: string; url: string | null; size: number }) {
  if (url) {
    return (
      // reason: an arbitrary remote avatar URL — next/image needs every host allow-listed.
      // eslint-disable-next-line @next/next/no-img-element
      <img src={url} alt="" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size }} />
    );
  }
  /* the letter is painted by CSS, not written as text: it is a picture of the name
     printed beside it, and as text it would become part of what the control "says" */
  return (
    <span
      aria-hidden
      data-initial={name.trim().slice(0, 1).toUpperCase()}
      className="grid shrink-0 place-items-center rounded-full bg-ink-900 font-semibold text-white shadow-hair before:content-[attr(data-initial)]"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    />
  );
}

function MenuLink({
  href,
  icon,
  children,
  onGo,
}: {
  href: string;
  icon: IconName;
  children: React.ReactNode;
  onGo: () => void;
}) {
  return (
    <Link
      href={href}
      role="menuitem"
      onClick={onGo}
      className="flex items-center gap-2 rounded-in px-2 py-[7px] text-body text-ink-600 transition-colors duration-150 ease-brand hover:bg-white/70 hover:text-ink-900"
    >
      <Icon name={icon} size={14} />
      {children}
    </Link>
  );
}
