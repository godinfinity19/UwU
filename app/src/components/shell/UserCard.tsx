'use client';

import { AnimatePresence, motion } from 'framer-motion';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState } from 'react';

import { signOut } from '@/lib/auth/actions';
import { cn } from '@/lib/cn';
import { ROLE_LABEL_AR, type MemberRole } from '@/lib/org/types';
import { useStudio } from '@/lib/studio/provider';
import type { Tier } from '@/lib/types';
import { Icon } from '@/components/ui/Icon';
import { Portal } from '@/components/ui/Portal';

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  The account plate — the top of the rail, where the logo used to be.
 * ════════════════════════════════════════════════════════════════════════════
 *
 * ## Three things were wrong with the first version, and all three are structural
 *
 * **1. It was at the bottom.** The rail's first item is the most-looked-at pixel
 * in the product, and it was spending it on a logo — a mark that tells a
 * signed-in user, on every page, something they already know. Who you are and
 * which plan you are on is the thing that actually belongs there.
 *
 * **2. Its menu opened INSIDE the sidebar.** `<aside>` carries
 * `overflow-y-auto`, and an absolutely-positioned child of a scroll container is
 * clipped by it — so the menu was trapped in a 236px column. That is not a
 * z-index problem and no stacking fix reaches it: the element has to LEAVE the
 * subtree. It is portalled to `<body>` now and anchored to the trigger's
 * measured rect.
 *
 * **3. It was a row.** A wide, short strip reads as a list item — one of the nav
 * links, only bigger. A square plate reads as an *object*: the thing the rail
 * belongs to rather than the first thing in it.
 *
 * ## The greeting, and why it appears a beat late
 *
 * "صباح الخير" depends on the READER's clock, not the server's. Rendering it
 * during SSR would either be the server's timezone (wrong for anyone else) or a
 * hydration mismatch. So it is computed after mount and fades in — one frame of
 * absence is cheaper than a greeting that says good morning at midnight.
 */

const GREETINGS: readonly [fromHour: number, text: string][] = [
  [5, 'صباح الخير'],
  [12, 'نهارك جميل'],
  [17, 'مساء الخير'],
  [22, 'ليلة هادئة'],
];

function greetingFor(d: Date): string {
  const h = d.getHours();
  if (h < 5) return 'ليلة هادئة';
  let out = GREETINGS[0]![1];
  for (const [from, text] of GREETINGS) if (h >= from) out = text;
  return out;
}

/** the plan, shown here instead of in the page header — see `AssistantButton` */
const TIER_LABEL: Record<Tier, string> = {
  free: 'الباقة المجانية',
  creator: 'باقة المبدع',
  business: 'باقة الأعمال',
};

const TIER_MARK: Record<Tier, string> = { free: '◇', creator: '✦', business: '◆' };

const MENU_WIDTH = 268;
const MENU_GAP = 10;
const VIEWPORT_MARGIN = 12;

/**
 * Where the account menu goes: BESIDE the rail, not under the plate.
 *
 * It used to take the trigger's own width and drop underneath it, which meant a
 * 236px column grew a second 236px column below itself — a menu the width of a
 * sidebar, running the height of one, reading as a page that had opened inside
 * the navigation. (It also spilled past the rail's edge, because a portalled
 * fixed element is not bound by the rail it visually belongs to.)
 *
 * A rail-anchored menu flies out sideways. Which side is decided by MEASUREMENT
 * rather than by `dir`: in Arabic the rail sits at the right and the menu opens
 * to its left, in English the mirror — and the same arithmetic answers both,
 * because the question is only ever "which side has room". Top-aligned to the
 * trigger and clamped so a short viewport cannot push it off-screen.
 */
function placeMenu(rect: DOMRect): React.CSSProperties {
  const spaceStart = rect.left; // room to the LEFT of the trigger, in pixels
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

/** low-alpha accents only — the plate stays black-dominant in all three states */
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
  /** the role INSIDE the active org — the same person can be an owner in one
      agency and a viewer in the next, so this is never a global property */
  role: MemberRole;
}) {
  const { view } = useStudio();
  const tier = view.data.settings.tier;

  const [open, setOpen] = useState(false);
  const [greeting, setGreeting] = useState<string | null>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setGreeting(greetingFor(new Date()));
  }, []);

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
    /* The menu is `fixed` and anchored to a measured rect, so it has to be
       re-measured when the page moves under it. */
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
        aria-label={`${userName} — الحساب والاشتراك`}
        className={cn(
          /* A square plate, not a strip: it is the object the rail belongs to,
             not the first item in it. No border, by instruction — the depth is
             carried by the gradient and one soft shadow.

             ⚠️ `shrink-0` is NOT defensive styling, it is the bug fix. The rail is
             `flex flex-col` with `overflow-y-auto`, and a flex item's default
             `flex-shrink: 1` lets the browser compress it BELOW its content
             height once the nav is taller than the viewport. This plate also
             carries `overflow-hidden`, so the compression did not overflow
             visibly — it silently clipped the plate down to a short strip with
             the plan pill cut off entirely. Every fixed-height block in a
             scrolling flex column needs this. */
          /* `gap-3`, not `justify-between` across a 168px box. Spreading three
             rows to the corners of a tall plate is what left the avatar stranded
             at the top with the name floating far below it — the eye read them
             as two unrelated things instead of as one identity. The plate is
             sized by its content now and the rows sit together. */
          'group/plate relative w-full shrink-0 overflow-hidden rounded-canvas p-[14px] text-start text-white',
          'flex flex-col gap-[14px]',
          'shadow-[0_2px_10px_rgb(24_23_26_/_0.18),0_14px_34px_-16px_rgb(24_23_26_/_0.45)]',
          'transition-shadow duration-240 ease-brand',
          'hover:shadow-[0_3px_14px_rgb(24_23_26_/_0.24),0_20px_44px_-18px_rgb(24_23_26_/_0.55)]',
        )}
        style={{
          backgroundImage: `linear-gradient(152deg, #0B0A0C 0%, #18171A 38%, #201F24 68%, ${TIER_ACCENT[tier]}24 100%)`,
        }}
      >
        {/* a very faint field so the plate is not a flat rectangle */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.5]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(45deg, rgb(255 255 255 / 0.035) 0 1px, transparent 1px 9px)',
            maskImage: 'linear-gradient(to top left, #000, transparent 72%)',
            WebkitMaskImage: 'linear-gradient(to top left, #000, transparent 72%)',
          }}
        />

        {/* The gear is a REAL link to settings, not a decoration. It is
            positioned rather than laid out so it cannot push the name around,
            and `stopPropagation` keeps it from also opening the menu — one
            control, one outcome. */}
        <Link
          href="/settings"
          aria-label="الإعدادات"
          onClick={(e) => e.stopPropagation()}
          className="absolute end-[10px] top-[10px] z-10 grid h-[26px] w-[26px] place-items-center rounded-full text-white/35 transition-[color,background-color,transform] duration-240 ease-brand hover:rotate-45 hover:bg-white/10 hover:text-white"
        >
          <Icon name="settings" size={14} />
        </Link>

        {/* Avatar and name on ONE row. The mark is what you recognise and the
            name is what confirms it — separating them onto two rows made the
            plate read as a header with a stray portrait above it. */}
        <span className="relative flex min-w-0 items-center gap-3 pe-[26px]">
          <PersonMark name={userName} url={avatarUrl} size={46} />

          <span className="min-w-0 flex-1">
            {/* the greeting arrives after mount — see the note above */}
            <span className="block h-[13px]">
              <AnimatePresence>
                {greeting ? (
                  <motion.span
                    key={greeting}
                    initial={{ opacity: 0, y: 3 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.28, ease: [0.2, 0.8, 0.25, 1] }}
                    className="block truncate font-mono text-mono-sm text-white/45"
                  >
                    {greeting}
                  </motion.span>
                ) : null}
              </AnimatePresence>
            </span>
            {/* `text-card`, not `text-lead`: a long handle at lead size wraps or
                truncates on a 204px rail, and a name you cannot read whole is
                worse than a name one step smaller. */}
            <span className="mt-[2px] block truncate text-card font-semibold leading-tight">
              {userName}
            </span>
            <span className="ltr-num mt-[1px] block truncate font-mono text-mono-xs text-white/35">
              {handle ? `@${handle}` : email}
            </span>
          </span>
        </span>

        {/* ── the plan, moved here from the page header ─────────────────────
            It used to be a plate in the overview's header, where it read as a
            button because that is what sits in a header's action slot. It is a
            STATE, not an action, and state belongs with the identity it
            describes. */}
        <span className="relative flex items-center gap-2 rounded-in border border-white/[0.06] bg-white/[0.07] px-[10px] py-[7px]">
          <span aria-hidden className="text-mono-lg leading-none" style={{ color: TIER_ACCENT[tier] }}>
            {TIER_MARK[tier]}
          </span>
          <span className="min-w-0 flex-1 truncate text-xs font-medium text-white/85">
            {TIER_LABEL[tier]}
          </span>
          {/* The chevron belongs to the PLATE, not to the plan — it is the menu's
              affordance and this row is the widest thing to hang it on. */}
          <Icon
            name="chevron-down"
            size={11}
            className={cn(
              'shrink-0 text-white/35 transition-transform duration-240 ease-brand',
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
              transition={{ duration: 0.19, ease: [0.2, 0.8, 0.25, 1] }}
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
                  {ROLE_LABEL_AR[role]} في هذه المؤسسة
                </span>
              </div>

              <div className="my-1 h-px bg-ink-150" />

              <MenuLink href="/account" icon="user" onGo={() => setOpen(false)}>
                حسابي
              </MenuLink>
              <MenuLink href="/billing/credits" icon="credits" onGo={() => setOpen(false)}>
                الاشتراك والاستهلاك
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

              <div className="my-1 h-px bg-ink-150" />

              {/*
                A real Server Action. `signOut` clears the httpOnly session cookie
                ON THE SERVER; navigating away in the browser would leave the
                session perfectly valid. This form is the thing that had to
                survive the avatar's move to the topbar, and now the plate's move
                to the top of the rail.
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
          </Portal>
        ) : null}
      </AnimatePresence>
    </>
  );
}

/**
 * The person's mark: their image when they have one, initials otherwise.
 *
 * Not `components/ui/Avatar`, which paints an initial on one of the five
 * CATEGORICAL series colours. Those five slots are spoken for — `lib/series.ts`
 * assigns one per platform, permanently — and reusing them for people means a
 * face and a platform can share a colour on the same screen. On this plate the
 * mark sits on near-black anyway, so it takes a neutral translucent fill.
 */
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
      className="grid shrink-0 place-items-center rounded-full border border-white/15 bg-white/10 font-semibold text-white"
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
