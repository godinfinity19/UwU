'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';

import { signOut } from '@/lib/auth/actions';
import { cn } from '@/lib/cn';
import { ROLE_LABEL_AR, type MemberRole } from '@/lib/org/types';
import { Avatar } from '@/components/ui/Avatar';
import { Icon } from '@/components/ui/Icon';

/**
 * The person, pinned to the bottom of the rail.
 *
 * ## Why this exists as a MOVE, not an addition
 *
 * The topbar avatar used to be the only identity surface in the product, and it
 * held the one thing that must never become unreachable: **sign-out**. That
 * avatar is now the organization switcher, so this card is where the person and
 * their exit went. If it were merely added, the product would briefly have had
 * two identity menus; if the move had been sloppy, it would have had none.
 *
 * The split it creates is the useful part:
 *
 *   topbar  → which WORKSPACE am I acting inside   (changes during a session)
 *   sidebar → who AM I                              (does not)
 *
 * ## Opens on hover *and* on click
 *
 * The owner asked for a hover menu. Hover alone is a trap — it is unreachable by
 * keyboard and by touch — so hover opens it, click toggles it, focus opens it,
 * and Escape closes it. The close is delayed by a beat on pointer-leave, because
 * the gap between the card and its menu is otherwise a place the pointer can
 * fall through and snap the menu shut mid-reach.
 */

const CLOSE_DELAY_MS = 180;

export function UserCard({
  userName,
  email,
  role,
  handle,
}: {
  userName: string;
  email: string;
  /** the role INSIDE the active org, not a global one */
  role: MemberRole;
  handle: string | null;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const timer = useRef<number | null>(null);

  const cancelClose = () => {
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  };
  const scheduleClose = () => {
    cancelClose();
    timer.current = window.setTimeout(() => setOpen(false), CLOSE_DELAY_MS);
  };

  useEffect(() => cancelClose, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open]);

  return (
    <div
      ref={box}
      className="relative"
      onMouseEnter={() => {
        cancelClose();
        setOpen(true);
      }}
      onMouseLeave={scheduleClose}
      onFocusCapture={() => {
        cancelClose();
        setOpen(true);
      }}
      onBlurCapture={scheduleClose}
    >
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn(
          'flex w-full items-center gap-[10px] rounded-xl border px-2 py-[7px] text-start transition-colors duration-150 ease-brand',
          open ? 'border-ink-200 bg-ink-50' : 'border-transparent hover:border-ink-150 hover:bg-ink-50',
        )}
      >
        <Avatar name={userName} size={30} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-ink-900">{userName}</span>
          <span className="ltr-num block truncate font-mono text-mono-sm text-ink-500">
            {handle ? `@${handle}` : email}
          </span>
        </span>
        <Icon
          name="chevron-up"
          size={12}
          className={cn('shrink-0 text-ink-400 transition-transform duration-150 ease-brand', open && 'rotate-180')}
        />
      </button>

      <AnimatePresence>
        {open ? (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: 6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.2, 0.8, 0.25, 1] }}
            /* Opens UPWARD: the card is pinned to the bottom of the rail, so a
               downward menu would render off-screen. */
            className="absolute bottom-full start-0 z-50 mb-1 w-[236px] rounded-card border border-ink-150 bg-white p-2 shadow-pop"
          >
            <div className="flex items-center gap-[10px] px-2 py-2">
              <Avatar name={userName} size={34} />
              <div className="min-w-0">
                <p className="truncate text-body font-semibold text-ink-900">{userName}</p>
                <p className="ltr-num truncate font-mono text-mono-sm text-ink-500">{email}</p>
              </div>
            </div>

            {/* The role is the one INSIDE the current organization — the same
                person can be an owner here and a viewer next door, so a global
                badge would be wrong in at least one of them. */}
            <div className="px-2 pb-2">
              <span className="inline-flex items-center gap-[5px] rounded-full bg-ink-100 px-[8px] py-[2px] font-mono text-mono-sm text-ink-600">
                <Icon name={role === 'owner' ? 'shield' : role === 'viewer' ? 'eye' : 'user'} size={11} />
                {ROLE_LABEL_AR[role]} في هذه المؤسسة
              </span>
            </div>

            <div className="my-1 h-px bg-ink-150" />

            <MenuLink href="/account" icon="user" onGo={() => setOpen(false)}>
              حسابي
            </MenuLink>
            <MenuLink href="/settings" icon="settings" onGo={() => setOpen(false)}>
              الإعدادات
            </MenuLink>
            <MenuLink href="/profile" icon="sparkles" onGo={() => setOpen(false)}>
              ملف المحتوى
            </MenuLink>
            <MenuLink href="/team" icon="team" onGo={() => setOpen(false)}>
              الأعضاء والدعوات
            </MenuLink>
            <MenuLink href="/billing/credits" icon="credits" onGo={() => setOpen(false)}>
              الاشتراك والاستهلاك
            </MenuLink>

            <div className="my-1 h-px bg-ink-150" />

            {/*
              A real Server Action, not a client redirect. `signOut` clears the
              httpOnly session cookie ON THE SERVER; navigating away in the
              browser would leave the session perfectly valid. This form is the
              thing that had to survive the avatar's move to the topbar.
            */}
            <form action={signOut}>
              <button
                type="submit"
                role="menuitem"
                className="flex w-full items-center gap-2 rounded-in px-2 py-[7px] text-body text-critical-ink transition-colors duration-150 ease-brand hover:bg-critical-wash"
              >
                <Icon name="logout" size={14} />
                تسجيل الخروج
              </button>
            </form>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </div>
  );
}

function MenuLink({
  href,
  icon,
  children,
  onGo,
}: {
  href: string;
  icon: string;
  children: React.ReactNode;
  onGo: () => void;
}) {
  return (
    <Link
      href={href}
      role="menuitem"
      onClick={onGo}
      className="flex items-center gap-2 rounded-in px-2 py-[7px] text-body text-ink-600 transition-colors duration-150 ease-brand hover:bg-ink-50 hover:text-ink-900"
    >
      <Icon name={icon} size={14} />
      {children}
    </Link>
  );
}
