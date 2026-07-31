import Image from 'next/image';
import Link from 'next/link';

import { Logomark } from '@/components/ui/Icon';

/**
 * The auth frame, in the product's own palette.
 *
 * A route group, so `(auth)` adds no URL segment: the pages are `/login`,
 * `/signup`, `/forgot`. It deliberately does **not** reuse `(app)/layout.tsx` —
 * a sign-in screen with a sidebar full of destinations you cannot reach yet is
 * offering nine doors and opening none.
 *
 * Two panels: the form on the reading side, an ink panel on the other. The ink
 * panel is where the character is allowed, for the same reason she is only on
 * ink everywhere else — on cream she competes with the persimmon accent; on ink
 * she is lit.
 *
 * Below `lg` the ink panel is **removed**, not stacked. On a phone, a form
 * someone came here to fill should not start below a screen of decoration.
 */
export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,1fr)_minmax(0,0.82fr)]">
      <div className="flex flex-col px-5 py-8 lg:px-12 lg:py-10">
        <Link href="/" className="flex shrink-0 items-center gap-3">
          <Logomark size={30} />
          <span className="text-sub font-semibold tracking-tight">UwUMat9</span>
        </Link>

        <div className="flex flex-1 items-center">
          <div className="w-full max-w-[400px] py-10 lg:py-14">{children}</div>
        </div>
      </div>

      <AuthAside />
    </div>
  );
}

/** the ink side — copy, one proof line, and the character */
function AuthAside() {
  return (
    <aside
      aria-hidden
      className="on-ink relative hidden overflow-hidden bg-ink-850 lg:flex lg:flex-col lg:justify-end"
    >
      {/* the two persimmon pools the dashboard's ink surfaces use, so this panel
          belongs to the same product rather than merely matching its colours */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(80% 60% at 70% 6%, rgba(217,84,43,.28), transparent 68%), radial-gradient(60% 50% at 10% 100%, rgba(255,138,92,.14), transparent 70%)',
        }}
      />

      {/* `next/image`, not a raw tag: the source is a 2.7 MB PNG and this panel
          renders on three routes. Unoptimised it would ship the full file every
          time; here it is resized and re-encoded per viewport. */}
      <Image
        src="/brand/greet.png"
        alt=""
        width={1536}
        height={1024}
        sizes="(max-width: 1024px) 0px, 42vw"
        className="pointer-events-none absolute inset-x-0 top-[4%] mx-auto h-auto w-[86%] select-none"
        draggable={false}
      />

      {/* `p-10` (40px), not `p-12`: the spacing scale is replaced rather than
          extended, so there is no step 12 and `p-12` compiled to nothing — this
          block has been sitting flush against the panel's edges. */}
      <div className="relative p-10">
        <p className="text-hero font-bold leading-tight tracking-tight text-white">
          فيديو واحد يدخل،
          <br />
          كل المنصات تخرج.
        </p>
        <p className="mt-3 max-w-[34ch] text-body leading-relaxed text-white/65">
          القص والكابشن والنشر والجدولة — من مكان واحد، وأنت تكتفي بالموافقة.
        </p>
      </div>
    </aside>
  );
}
