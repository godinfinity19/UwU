'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { cn } from '@/lib/cn';
import { ROLE_LABEL_AR, type MemberRole } from '@/lib/org/types';
import { usePrefs } from '@/lib/prefs';
import { useStudio } from '@/lib/studio/provider';
import type { Tier } from '@/lib/types';
import { Icon } from '@/components/ui/Icon';
import { Portal } from '@/components/ui/Portal';
import { useMascot } from '@/components/uwu/useMascot';
import { EASE } from '@/lib/motion';

const GREETINGS_AR: readonly [fromHour: number, text: string][] = [
  [5, 'صباح الخير'],
  [12, 'نهارك جميل'],
  [17, 'مساء الخير'],
  [22, 'ليلة هادئة'],
];

const GREETINGS_EN: readonly [fromHour: number, text: string][] = [
  [5, 'Good morning'],
  [12, 'Good afternoon'],
  [17, 'Good evening'],
  [22, 'Quiet night'],
];

function greetingFor(d: Date, locale: 'ar' | 'en'): string {
  const h = d.getHours();
  const table = locale === 'en' ? GREETINGS_EN : GREETINGS_AR;
  if (h < 5) return locale === 'en' ? 'Quiet night' : 'ليلة هادئة';
  let out = table[0]![1];
  for (const [from, text] of table) if (h >= from) out = text;
  return out;
}

const TIER_LABEL_AR: Record<Tier, string> = {
  free: 'الباقة المجانية',
  creator: 'باقة المبدع',
  business: 'باقة الأعمال',
};

const TIER_LABEL_EN: Record<Tier, string> = {
  free: 'Free Plan',
  creator: 'Creator Plan',
  business: 'Business Plan',
};

const ROLE_LABEL_EN: Record<MemberRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
};

const TIER_MARK: Record<Tier, string> = { free: '◇', creator: '✦', business: '◆' };

const MENU_WIDTH = 268;
const MENU_GAP = 10;
const VIEWPORT_MARGIN = 12;

function placeMenu(rect: DOMRect): React.CSSProperties {
  const spaceStart = rect.left;
  const openToLeft = spaceStart >= MENU_WIDTH + MENU_GAP + VIEWPORT_MARGIN;
  const left = openToLeft ? rect.left - MENU_WIDTH - MENU_GAP : rect.right + MENU_GAP;

  return {
    position: 'fixed',
    top: Math.max(VIEWPORT_MARGIN, Math.min(rect.top, window.innerHeight - 420)),
    left: Math.max(VIEWPORT_MARGIN, Math.min(left, window.innerWidth - MENU_WIDTH - VIEWPORT_MARGIN)),
    width: MENU_WIDTH,
    zIndex: 80,
  };
}

const TIER_ACCENT: Record<Tier, string> = {
  free: '#918F98',
  creator: '#FF8A5C',
  business: '#E5C158',
};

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
  const { view } = useStudio();
  const { locale } = usePrefs();
  const isEn = locale === 'en';
  const tier = view.data.settings.tier;
  const mascot = useMascot('welcome');

  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [greeting, setGreeting] = useState<string | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const handleSignOut = useCallback(
    async (e?: React.MouseEvent) => {
      if (e) {
        e.preventDefault();
        e.stopPropagation();
      }
      if (signingOut) return;
      setSigningOut(true);
      setOpen(false);
      mascot.flash('welcome', 2500);
      try {
        const res = await fetch('/api/auth/signout', {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
        });
        const data = (await res.json().catch(() => null)) as { redirectTo?: string } | null;
        window.location.replace(data?.redirectTo || '/login');
      } catch {
        window.location.href = '/api/auth/signout';
      }
    },
    [mascot, signingOut],
  );

  useEffect(() => {
    setGreeting(greetingFor(new Date(), locale));
  }, [locale]);

  const place = useCallback(() => {
    if (trigger.current) setRect(trigger.current.getBoundingClientRect());
  }, []);

  useEffect(() => {
    if (!open) return;
    place();

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!trigger.current?.contains(t) && !menu.current?.contains(t)) setOpen(false);
    };
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, place]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={isEn ? `${userName} — Account & Subscription` : `${userName} — الحساب والاشتراك`}
        className={cn(
          'group/plate relative w-full shrink-0 overflow-hidden rounded-canvas border border-ink-850 bg-ink-900 p-[12px] text-start text-white',
          'flex flex-col gap-[10px]',
          'shadow-[0_2px_10px_rgb(24_23_26_/_0.18),0_14px_34px_-16px_rgb(24_23_26_/_0.45)]',
          'transition-shadow duration-240 ease-brand',
          'hover:shadow-[0_3px_14px_rgb(24_23_26_/_0.24),0_20px_44px_-18px_rgb(24_23_26_/_0.55)]',
        )}
        style={{
          backgroundColor: '#0E0D10',
          backgroundImage: 'linear-gradient(152deg, #0B0A0C 0%, #121115 54%, #18171A 100%)',
        }}
      >
        <span className="absolute end-[8px] top-[8px] z-10 flex items-center gap-1">
          <Link
            href="/settings"
            aria-label={isEn ? 'Settings' : 'الإعدادات'}
            onClick={(e) => e.stopPropagation()}
            className="grid h-[26px] w-[26px] place-items-center rounded-full text-white/45 transition-[color,background-color,transform] duration-240 ease-brand hover:rotate-45 hover:bg-ink-850 hover:text-white"
          >
            <Icon name="settings" size={13} />
          </Link>
          <span
            role="button"
            tabIndex={0}
            title={isEn ? 'Sign Out' : 'تسجيل الخروج'}
            aria-label={isEn ? 'Sign Out' : 'تسجيل الخروج'}
            onClick={handleSignOut}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                void handleSignOut();
              }
            }}
            className="grid h-[26px] w-[26px] place-items-center rounded-full text-white/45 transition-colors duration-150 ease-brand hover:bg-critical-ink/25 hover:text-critical-lift"
          >
            <Icon name="logout" size={13} />
          </span>
        </span>

        <span className="relative flex min-w-0 items-center gap-3 pe-[52px]">
          <PersonMark name={userName} url={avatarUrl} size={40} />

          <span className="min-w-0 flex-1">
            <span className="block h-[13px]">
              <AnimatePresence>
                {greeting ? (
                  <motion.span
                    key={greeting}
                    initial={{ opacity: 0, y: 3 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.28, ease: EASE }}
                    className="block truncate font-mono text-mono-sm text-white/50"
                  >
                    {greeting}
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </span>
            <span className="mt-[2px] block truncate text-body font-semibold leading-tight">
              {userName}
            </span>
            <span className="ltr-num mt-[1px] block truncate font-mono text-mono-xs text-white/45">
              {handle ? `@${handle}` : email}
            </span>
          </span>
        </span>

        <span className="relative flex items-center gap-2 rounded-in border border-white/10 bg-ink-850 px-[10px] py-[6px]">
          <span aria-hidden className="text-mono-lg leading-none" style={{ color: TIER_ACCENT[tier] }}>
            {TIER_MARK[tier]}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-white/90">
            {isEn ? TIER_LABEL_EN[tier] : TIER_LABEL_AR[tier]}
          </span>
          <Icon
            name="chevron-down"
            size={11}
            className={cn(
              'shrink-0 text-white/45 transition-transform duration-240 ease-brand',
              open && 'rotate-180',
            )}
          />
        </span>
      </button>

      {/* ── the menu, OUTSIDE the scroll container ───────────────────────── */}
      <AnimatePresence>
        {open && rect ? (
          <Portal>
            <motion.div
              ref={menu}
              role="menu"
              /* It comes OUT of the rail, so it enters from the rail's side —
                 the motion and the geometry have to agree or the menu reads as
                 having appeared rather than as having opened. */
              initial={{ opacity: 0, x: 10, scale: 0.98 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: 8, scale: 0.98 }}
              transition={{ duration: 0.19, ease: EASE }}
              style={placeMenu(rect)}
              className="rounded-card border border-ink-150 bg-white p-2 shadow-pop"
            >
              <div className="flex items-center gap-[10px] px-2 py-2">
                <PersonMark name={userName} url={avatarUrl} size={34} />
                <div className="min-w-0">
                  <p className="truncate text-body font-semibold text-ink-900">{userName}</p>
                  <p className="ltr-num truncate font-mono text-mono-sm text-ink-500">
                    {handle ? `@${handle}` : email}
                  </p>
                </div>
              </div>

              {/* the role is the one INSIDE the current organization */}
              <div className="px-2 pb-2">
                <span className="inline-flex items-center gap-[5px] rounded-full bg-ink-100 px-[8px] py-[2px] font-mono text-mono-sm text-ink-600">
                  <Icon name={role === 'owner' ? 'shield' : role === 'viewer' ? 'eye' : 'user'} size={11} />
                  {isEn ? `${ROLE_LABEL_EN[role]} in this workspace` : `${ROLE_LABEL_AR[role]} في هذه المؤسسة`}
                </span>
              </div>

              <div className="my-1 h-px bg-ink-150" />

              <MenuLink href="/account" icon="user" onGo={() => setOpen(false)}>
                {isEn ? 'My Account' : 'حسابي'}
              </MenuLink>
              <MenuLink href="/billing/credits" icon="credits" onGo={() => setOpen(false)}>
                {isEn ? 'Subscription & Usage' : 'الاشتراك والاستهلاك'}
              </MenuLink>
              <MenuLink href="/settings" icon="settings" onGo={() => setOpen(false)}>
                {isEn ? 'Settings' : 'الإعدادات'}
              </MenuLink>
              <MenuLink href="/profile" icon="sparkles" onGo={() => setOpen(false)}>
                {isEn ? 'Content Profile' : 'ملف المحتوى'}
              </MenuLink>
              <MenuLink href="/team" icon="team" onGo={() => setOpen(false)}>
                {isEn ? 'Team & Invitations' : 'الأعضاء والدعوات'}
              </MenuLink>

              <div className="my-1 h-px bg-ink-150" />

              <button
                type="button"
                role="menuitem"
                disabled={signingOut}
                onClick={handleSignOut}
                className="flex w-full items-center gap-2 rounded-in px-2 py-[7px] text-body font-medium text-critical-ink transition-colors duration-150 ease-brand hover:bg-critical-wash disabled:opacity-50"
              >
                <Icon name="logout" size={14} />
                {signingOut
                  ? isEn
                    ? 'Signing out…'
                    : 'جارٍ تسجيل الخروج…'
                  : isEn
                    ? 'Sign Out'
                    : 'تسجيل الخروج'}
              </button>
            </motion.div>
          </Portal>
        ) : null}
      </AnimatePresence>
    </>
  );
}

function PersonMark({ name, url, size }: { name: string; url: string | null; size: number }) {
  if (url) {
    return (
      // reason: an arbitrary remote avatar URL — next/image needs every host allow-listed.
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={url}
        alt=""
        className="shrink-0 rounded-full object-cover"
        style={{ width: size, height: size }}
      />
    );
  }
  return (
    <span
      aria-hidden
      className="grid shrink-0 place-items-center rounded-full border border-white/15 bg-ink-850 font-semibold text-white"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.38) }}
    >
      {name.trim().slice(0, 1)}
    </span>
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
