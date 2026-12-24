'use client';

// eslint-disable-next-line no-restricted-syntax -- reason: a gradient and the url() that reads it are drawn together and nothing else points at them, so the first id does
import { useId, type ReactNode } from 'react';

/**
 * ── The ways a video comes in, as icons (`source-field.tsx`) ────────────────
 *
 * Our own drawings of a computer, a phone, a cloud and an archive box, at the size and weight of YouTube's icon beside
 * them (26 wide on a 28 by 24 grid): solid, in the product's coral, one white mark in each. No company's mark is drawn
 * here: the channel way shows YouTube's official file, and a cloud service is written by its name.
 */

function Glyph({ children }: { children: (fill: string) => ReactNode }) {
  const id = useId();
  return (
    <svg aria-hidden viewBox="0 0 28 24" width={25} height={21.5} fill="none" className="shrink-0">
      <defs>
        <linearGradient id={id} x1="3" y1="2" x2="25" y2="22" gradientUnits="userSpaceOnUse">
          <stop offset="0" style={{ stopColor: 'var(--brand-600)' }} />
          {/* the first stop of the logo's mark gradient (`--brand-mark`) */}
          <stop offset="0.5" stopColor="#d2665a" />
          <stop offset="1" style={{ stopColor: 'var(--brand-500)' }} />
        </linearGradient>
      </defs>
      {children(`url(#${id})`)}
    </svg>
  );
}

const MARK = { stroke: '#fff', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

/** A laptop taking a file up. */
export function ComputerIcon() {
  return (
    <Glyph>
      {(fill) => (
        <>
          <rect x="4" y="2" width="20" height="14.6" rx="3.2" fill={fill} />
          <path d="M1.7 18.4h24.6c.6 0 1 .6.8 1.1a3 3 0 0 1-2.8 2H3.7a3 3 0 0 1-2.8-2c-.2-.5.2-1.1.8-1.1Z" fill={fill} />
          <path d="M14 13V6.4M11 9.3l3-3 3 3" {...MARK} />
        </>
      )}
    </Glyph>
  );
}

/** The same on a phone. */
export function PhoneIcon() {
  return (
    <Glyph>
      {(fill) => (
        <>
          <rect x="7.2" y="0.8" width="13.6" height="22.4" rx="3.4" fill={fill} />
          <path d="M14 14.4V7.6M11.3 10.2 14 7.5l2.7 2.7M12.4 19.4h3.2" {...MARK} strokeWidth={1.9} />
        </>
      )}
    </Glyph>
  );
}

/** A cloud handing a file down. */
export function CloudIcon() {
  return (
    <Glyph>
      {(fill) => (
        <>
          <path d="M8.2 21a6.3 6.3 0 0 1-1.1-12.5A8.1 8.1 0 0 1 22.1 9.9 5.6 5.6 0 0 1 21.4 21H8.2Z" fill={fill} />
          <path d="M14 10.4v6.8M11 14.4l3 3 3-3" {...MARK} />
        </>
      )}
    </Glyph>
  );
}

/** An archive box. */
export function ArchiveIcon() {
  return (
    <Glyph>
      {(fill) => (
        <>
          <rect x="2.4" y="2.2" width="23.2" height="6" rx="2.2" fill={fill} />
          <path d="M4.4 9.8h19.2v8.4a3.6 3.6 0 0 1-3.6 3.6H8a3.6 3.6 0 0 1-3.6-3.6V9.8Z" fill={fill} />
          <path d="M14 12.2v6M11.2 15.6 14 18.4l2.8-2.8" {...MARK} />
        </>
      )}
    </Glyph>
  );
}
