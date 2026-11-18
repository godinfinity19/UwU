import Image from 'next/image';
import type { ReactNode, SVGProps } from 'react';

/**
 * One icon set, one grid, one weight.
 *
 * 24×24 viewBox · 1.5 stroke · round caps and joins · currentColor.
 * Hand-drawn on the same grid instead of pulling a library, because mixing two
 * icon families is the fastest way to make a careful layout look assembled from
 * parts. Every glyph below reads correctly at 14px.
 */

const P = {
  /* ── navigation ─────────────────────────────────────────────────────── */
  dashboard: (
    <>
      <rect x="3.25" y="3.25" width="7.5" height="7.5" rx="2" />
      <rect x="13.25" y="3.25" width="7.5" height="4.5" rx="1.75" />
      <rect x="13.25" y="10.25" width="7.5" height="10.5" rx="2" />
      <rect x="3.25" y="13.25" width="7.5" height="7.5" rx="2" />
    </>
  ),
  library: (
    <>
      <rect x="2.75" y="4.75" width="18.5" height="14.5" rx="2.5" />
      <path d="M7.5 4.75v14.5M16.5 4.75v14.5" />
      <path d="M2.75 12h18.5" />
    </>
  ),
  platforms: (
    <>
      <circle cx="12" cy="12" r="9.25" />
      <path d="M2.9 9.5h18.2M2.9 14.5h18.2" />
      <path d="M12 2.75c2.4 2.6 3.6 5.7 3.6 9.25S14.4 18.65 12 21.25c-2.4-2.6-3.6-5.7-3.6-9.25S9.6 5.35 12 2.75Z" />
    </>
  ),
  automations: (
    <>
      <rect x="2.75" y="3.5" width="6" height="5" rx="1.75" />
      <rect x="15.25" y="8" width="6" height="5" rx="1.75" />
      <rect x="2.75" y="15.5" width="6" height="5" rx="1.75" />
      <path d="M8.75 6h3.25a2 2 0 0 1 2 2v2.5h1.25" />
      <path d="M8.75 18h3.25a2 2 0 0 0 2-2v-2.5h1.25" />
    </>
  ),
  ideas: (
    <>
      <path d="M9 17.5h6" />
      <path d="M10 20.5h4" />
      <path d="M12 3.25a6 6 0 0 0-3.6 10.8c.5.38.85.95.85 1.6v.35h5.5v-.35c0-.65.35-1.22.85-1.6A6 6 0 0 0 12 3.25Z" />
    </>
  ),
  team: (
    <>
      <circle cx="9" cy="8.25" r="3.5" />
      <path d="M2.9 19.75a6.2 6.2 0 0 1 12.2 0" />
      <path d="M16.25 5.2a3.5 3.5 0 0 1 0 6.6" />
      <path d="M17.6 14.6a6.2 6.2 0 0 1 3.5 5.15" />
    </>
  ),
  goals: (
    <>
      <circle cx="12" cy="12" r="8.75" />
      <circle cx="12" cy="12" r="4.75" />
      <circle cx="12" cy="12" r="1" fill="currentColor" stroke="none" />
    </>
  ),
  settings: (
    <>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <circle cx="16" cy="7" r="2.25" />
      <circle cx="8" cy="17" r="2.25" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9.25" />
      <path d="M9.4 9.2a2.7 2.7 0 0 1 5.25.85c0 1.8-2.65 2.2-2.65 3.95" />
      <circle cx="12" cy="17.4" r=".9" fill="currentColor" stroke="none" />
    </>
  ),

  /* ── actions ────────────────────────────────────────────────────────── */
  search: (
    <>
      <circle cx="10.75" cy="10.75" r="6.5" />
      <path d="M15.6 15.6 20.5 20.5" />
    </>
  ),
  bell: (
    <>
      <path d="M18 9.25a6 6 0 1 0-12 0c0 4.1-1.5 5.4-1.5 5.4h15S18 13.35 18 9.25Z" />
      <path d="M10.2 18.4a2 2 0 0 0 3.6 0" />
    </>
  ),
  plus: <path d="M12 5.5v13M5.5 12h13" />,
  minus: <path d="M5.5 12h13" />,
  close: <path d="M6.5 6.5l11 11M17.5 6.5l-11 11" />,
  check: <path d="M5 12.8 9.6 17.2 19 7.4" />,
  'chevron-right': <path d="M9.5 5.5 16 12l-6.5 6.5" />,
  'chevron-left': <path d="M14.5 5.5 8 12l6.5 6.5" />,
  'chevron-down': <path d="M5.5 9.5 12 16l6.5-6.5" />,
  'chevron-up': <path d="M5.5 14.5 12 8l6.5 6.5" />,
  'arrow-right': (
    <>
      <path d="M4.5 12h15" />
      <path d="M13.5 6 19.5 12l-6 6" />
    </>
  ),
  'arrow-left': (
    <>
      <path d="M19.5 12h-15" />
      <path d="M10.5 6 4.5 12l6 6" />
    </>
  ),
  'arrow-up-right': (
    <>
      <path d="M6.5 17.5 17.5 6.5" />
      <path d="M9 6.5h8.5V15" />
    </>
  ),
  'trending-up': (
    <>
      <path d="M3.5 16.5 9 11l3.5 3.5L20.5 6.5" />
      <path d="M15 6.5h5.5V12" />
    </>
  ),
  'trending-down': (
    <>
      <path d="M3.5 7.5 9 13l3.5-3.5L20.5 17.5" />
      <path d="M15 17.5h5.5V12" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 12a8 8 0 1 1-2.6-5.9" />
      <path d="M20.5 4.5V10h-5.2" />
    </>
  ),
  external: (
    <>
      <path d="M13.5 4.5h6v6" />
      <path d="M19.5 4.5 11 13" />
      <path d="M18 14.5v3.75a1.75 1.75 0 0 1-1.75 1.75H5.75A1.75 1.75 0 0 1 4 18.25V7.75A1.75 1.75 0 0 1 5.75 6H9.5" />
    </>
  ),
  download: (
    <>
      <path d="M12 3.75v11" />
      <path d="M7.75 10.5 12 14.75l4.25-4.25" />
      <path d="M4.5 18.25v.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-.5" />
    </>
  ),
  upload: (
    <>
      <path d="M12 15.5v-11" />
      <path d="M7.75 8.75 12 4.5l4.25 4.25" />
      <path d="M4.5 18.25v.5a1.5 1.5 0 0 0 1.5 1.5h12a1.5 1.5 0 0 0 1.5-1.5v-.5" />
    </>
  ),
  play: <path d="M8.5 5.6v12.8l10.2-6.4z" fill="currentColor" stroke="none" />,
  pause: (
    <>
      <rect x="7.75" y="5.5" width="3.25" height="13" rx="1.25" fill="currentColor" stroke="none" />
      <rect x="13" y="5.5" width="3.25" height="13" rx="1.25" fill="currentColor" stroke="none" />
    </>
  ),
  /* a clip's sound in the publish window's preview: on, and off */
  volume: (
    <>
      <path d="M4.25 9.75h3l4.5-3.75v12l-4.5-3.75h-3Z" />
      <path d="M15.25 9.25a4 4 0 0 1 0 5.5" />
      <path d="M17.75 6.75a7.5 7.5 0 0 1 0 10.5" />
    </>
  ),
  'volume-off': (
    <>
      <path d="M4.25 9.75h3l4.5-3.75v12l-4.5-3.75h-3Z" />
      <path d="m15.75 9.75 4.5 4.5" />
      <path d="m20.25 9.75-4.5 4.5" />
    </>
  ),
  command: (
    <path d="M8.75 15.25a2.75 2.75 0 1 1-2.75 2.75V6a2.75 2.75 0 1 1 2.75 2.75h6.5A2.75 2.75 0 1 1 18 6v12a2.75 2.75 0 1 1-2.75-2.75Z" />
  ),

  /* ── status ─────────────────────────────────────────────────────────── */
  alert: (
    <>
      <path d="M10.6 4.2 3 17.4A1.6 1.6 0 0 0 4.4 19.8h15.2a1.6 1.6 0 0 0 1.4-2.4L13.4 4.2a1.6 1.6 0 0 0-2.8 0Z" />
      <path d="M12 9.5v3.8" />
      <circle cx="12" cy="16.4" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9.25" />
      <path d="M12 11v6" />
      <circle cx="12" cy="7.7" r=".9" fill="currentColor" stroke="none" />
    </>
  ),
  'check-circle': (
    <>
      <circle cx="12" cy="12" r="9.25" />
      <path d="M7.9 12.4l2.9 2.8 5.3-6" />
    </>
  ),
  'x-circle': (
    <>
      <circle cx="12" cy="12" r="9.25" />
      <path d="M9 9l6 6M15 9l-6 6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9.25" />
      <path d="M12 7.25V12l3.25 2" />
    </>
  ),
  lock: (
    <>
      <rect x="4.75" y="10.5" width="14.5" height="9.75" rx="2.25" />
      <path d="M8.5 10.5V8.25a3.5 3.5 0 0 1 7 0V10.5" />
    </>
  ),
  spinner: (
    <>
      <path d="M12 3.25v3.5" opacity=".95" />
      <path d="M12 17.25v3.5" opacity=".35" />
      <path d="M3.25 12h3.5" opacity=".5" />
      <path d="M17.25 12h3.5" opacity=".75" />
      <path d="M5.8 5.8l2.5 2.5" opacity=".65" />
      <path d="M15.7 15.7l2.5 2.5" opacity=".85" />
      <path d="M5.8 18.2l2.5-2.5" opacity=".4" />
      <path d="M15.7 8.3l2.5-2.5" opacity=".9" />
    </>
  ),

  /* ── domain ─────────────────────────────────────────────────────────── */
  scissors: (
    <>
      <circle cx="6.25" cy="17.25" r="2.75" />
      <circle cx="6.25" cy="6.75" r="2.75" />
      <path d="M8.6 8.2 19.5 18.5" />
      <path d="M8.6 15.8 19.5 5.5" />
    </>
  ),
  captions: (
    <>
      <rect x="2.75" y="5.25" width="18.5" height="13.5" rx="2.5" />
      <path d="M10 10.6a2.6 2.6 0 1 0 0 2.8" />
      <path d="M17 10.6a2.6 2.6 0 1 0 0 2.8" />
    </>
  ),
  thumbnail: (
    <>
      <rect x="2.75" y="4.75" width="18.5" height="14.5" rx="2.5" />
      <circle cx="8.5" cy="9.75" r="1.75" />
      <path d="M3.2 17.2 9 12.4l4.2 3.5 3-2.6 4.6 3.9" />
    </>
  ),
  copyright: (
    <>
      <path d="M12 3.4 4.75 6.1v5.5c0 4 3 7.6 7.25 8.9 4.25-1.3 7.25-4.9 7.25-8.9V6.1Z" />
      <path d="M14.2 10.2a2.9 2.9 0 1 0 0 3.9" />
    </>
  ),
  film: (
    <>
      <rect x="3.25" y="4.75" width="17.5" height="14.5" rx="2.25" />
      <path d="M3.25 9.25h4M3.25 14.75h4M16.75 9.25h4M16.75 14.75h4" />
      <path d="M7.25 4.75v14.5M16.75 4.75v14.5" />
    </>
  ),
  layers: (
    <>
      <path d="M12 3.75 3.5 8.25 12 12.75l8.5-4.5Z" />
      <path d="M3.5 12.75 12 17.25l8.5-4.5" />
      <path d="M3.5 16.75 12 21.25l8.5-4.5" />
    </>
  ),
  zap: <path d="M13.6 2.75 5.5 13.4h5.2l-.9 7.85 8.1-10.65h-5.2Z" />,
  spark: (
    <>
      <path d="M12 3.25l1.55 4.45L18 9.25l-4.45 1.55L12 15.25l-1.55-4.45L6 9.25l4.45-1.55Z" />
      <path d="M17.75 15.5l.7 1.95 1.95.7-1.95.7-.7 1.95-.7-1.95-1.95-.7 1.95-.7Z" />
    </>
  ),
  credits: (
    <>
      <rect x="2.75" y="5.75" width="18.5" height="12.5" rx="2.5" />
      <path d="M2.75 10h18.5" />
      <path d="M6.5 14.25h3.5" />
    </>
  ),
  link: (
    <>
      <path d="M10.2 13.8a3.6 3.6 0 0 1 0-5.1l2.6-2.6a3.6 3.6 0 0 1 5.1 5.1l-1.3 1.3" />
      <path d="M13.8 10.2a3.6 3.6 0 0 1 0 5.1l-2.6 2.6a3.6 3.6 0 0 1-5.1-5.1l1.3-1.3" />
    </>
  ),
  unlink: (
    <>
      <path d="M9.4 14.6 6.9 17.1a3.6 3.6 0 0 1-5.1-5.1L4.3 9.5" />
      <path d="M14.6 9.4l2.5-2.5a3.6 3.6 0 0 1 5.1 5.1l-2.5 2.5" />
      <path d="M4 4l16 16" />
    </>
  ),
  logs: (
    <>
      <rect x="2.75" y="4.25" width="18.5" height="15.5" rx="2.5" />
      <path d="M6.75 9.25 9 11.5l-2.25 2.25" />
      <path d="M11.75 14h5.5" />
    </>
  ),
  file: (
    <>
      <path d="M13.5 3.5H7.75A1.75 1.75 0 0 0 6 5.25v13.5a1.75 1.75 0 0 0 1.75 1.75h8.5A1.75 1.75 0 0 0 18 18.75V8Z" />
      <path d="M13.5 3.5V8H18" />
      <path d="M9.25 12.5h5.5M9.25 16h3.5" />
    </>
  ),
  eye: (
    <>
      <path d="M2.75 12S6 6.25 12 6.25 21.25 12 21.25 12 18 17.75 12 17.75 2.75 12 2.75 12Z" />
      <circle cx="12" cy="12" r="2.75" />
    </>
  ),
  calendar: (
    <>
      <rect x="3.25" y="5.5" width="17.5" height="14.75" rx="2.5" />
      <path d="M3.25 10h17.5" />
      <path d="M8.25 3.5v4M15.75 3.5v4" />
    </>
  ),
  filter: <path d="M4 6.25h16L13.75 13v6l-3.5-1.75V13Z" />,
  user: (
    <>
      <circle cx="12" cy="8.25" r="3.75" />
      <path d="M4.75 20.25a7.25 7.25 0 0 1 14.5 0" />
    </>
  ),
  logout: (
    <>
      <path d="M14.5 4.5H6.75A1.75 1.75 0 0 0 5 6.25v11.5a1.75 1.75 0 0 0 1.75 1.75H14.5" />
      <path d="M11 12h9.25" />
      <path d="M17.5 8.5 21 12l-3.5 3.5" />
    </>
  ),
  wand: (
    <>
      <path d="M5 19 15.5 8.5" />
      <path d="M17.5 3.5l.85 2.4 2.4.85-2.4.85-.85 2.4-.85-2.4-2.4-.85 2.4-.85Z" />
      <path d="M6.5 4.5l.55 1.55 1.55.55-1.55.55L6.5 8.7l-.55-1.55L4.4 6.6l1.55-.55Z" />
    </>
  ),

  /* ── added for the second wave of surfaces ─────────────────────────────────
     Same 24 grid, same 1.5 stroke, same terminal treatment as everything above.
     A second icon family mixed into this one is the fastest way to make a
     considered interface look assembled, so new glyphs are drawn, not imported. */
  grid: (
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.75" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.75" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.75" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.75" />
    </>
  ),
  rows: (
    <>
      <rect x="3.5" y="4.5" width="17" height="5" rx="1.75" />
      <rect x="3.5" y="14.5" width="17" height="5" rx="1.75" />
    </>
  ),
  chat: (
    <>
      <path d="M20.25 12.75A6.75 6.75 0 0 1 13.5 19.5H8.4L4.5 22v-4.1a6.75 6.75 0 0 1-.75-3.1v-2.55A6.75 6.75 0 0 1 10.5 5.5h3a6.75 6.75 0 0 1 6.75 6.75Z" />
      <path d="M9 12h6" />
    </>
  ),
  send: (
    <>
      <path d="M20.5 3.5 10.75 13.25" />
      <path d="M20.5 3.5 14.25 20.5l-3.5-7.25L3.5 9.75Z" />
    </>
  ),
  bot: (
    <>
      <rect x="4" y="8" width="16" height="11" rx="3" />
      <path d="M12 4.25V8" />
      <circle cx="12" cy="3.5" r="1.25" />
      <path d="M9.25 12.75v1.5M14.75 12.75v1.5" />
    </>
  ),
  tool: (
    <>
      <path d="M15.4 3.6a5 5 0 0 0-6.3 6.3L3.9 15.1a2 2 0 0 0 2.83 2.83l5.2-5.2a5 5 0 0 0 6.3-6.3l-2.9 2.9-2.13-2.12Z" />
    </>
  ),
  coin: (
    <>
      <ellipse cx="12" cy="7" rx="7.25" ry="3.25" />
      <path d="M4.75 7v10c0 1.8 3.25 3.25 7.25 3.25s7.25-1.45 7.25-3.25V7" />
      <path d="M4.75 12c0 1.8 3.25 3.25 7.25 3.25S19.25 13.8 19.25 12" />
    </>
  ),
  shield: (
    <>
      <path d="M12 3 19.25 5.75v5.5c0 4.3-3 7.7-7.25 9.25-4.25-1.55-7.25-4.95-7.25-9.25v-5.5Z" />
      <path d="M9.25 12 11.5 14.25 15 10.5" />
    </>
  ),
  branch: (
    <>
      <circle cx="6.25" cy="5.75" r="2.25" />
      <circle cx="17.75" cy="12" r="2.25" />
      <circle cx="17.75" cy="19" r="2.25" />
      <path d="M6.25 8v8a3 3 0 0 0 3 3h6.25" />
      <path d="M6.25 8a4 4 0 0 0 4 4h5.25" />
    </>
  ),
  drag: (
    <>
      <circle cx="9" cy="6" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15" cy="6" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="9" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15" cy="12" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="9" cy="18" r="1.15" fill="currentColor" stroke="none" />
      <circle cx="15" cy="18" r="1.15" fill="currentColor" stroke="none" />
    </>
  ),
  edit: (
    <>
      <path d="M4.5 19.5h3.25L18.6 8.65a1.77 1.77 0 0 0 0-2.5l-.75-.75a1.77 1.77 0 0 0-2.5 0L4.5 16.25Z" />
      <path d="M14.25 7 17 9.75" />
    </>
  ),
  trash: (
    <>
      <path d="M4.75 6.5h14.5" />
      <path d="M9.25 6.5V4.75h5.5V6.5" />
      <path d="M6.5 6.5l.8 12a1.75 1.75 0 0 0 1.75 1.6h5.9a1.75 1.75 0 0 0 1.75-1.6l.8-12" />
      <path d="M10.5 10.5v6M13.5 10.5v6" />
    </>
  ),
  save: (
    <>
      <path d="M5.5 4.75h10.1L19.25 8.4v10.85a1.75 1.75 0 0 1-1.75 1.75h-12a1.75 1.75 0 0 1-1.75-1.75V6.5a1.75 1.75 0 0 1 1.75-1.75Z" />
      <path d="M8 4.75v5h7v-5" />
      <rect x="8" y="13.5" width="8" height="7.5" rx="1" />
    </>
  ),
  sliders: (
    <>
      <path d="M4.5 8h6M14.5 8h5M4.5 16h3M11.5 16h8" />
      <circle cx="12.5" cy="8" r="2.25" />
      <circle cx="9.5" cy="16" r="2.25" />
    </>
  ),
  globe: (
    <>
      <circle cx="12" cy="12" r="8.75" />
      <path d="M3.4 9.75h17.2M3.4 14.25h17.2" />
      <path d="M12 3.25c2.2 2.4 3.3 5.4 3.3 8.75S14.2 18.35 12 20.75c-2.2-2.4-3.3-5.4-3.3-8.75S9.8 5.65 12 3.25Z" />
    </>
  ),
  history: (
    <>
      <path d="M3.75 12a8.25 8.25 0 1 0 2.6-6" />
      <path d="M3.5 4v4h4" />
      <path d="M12 7.75V12l3 1.75" />
    </>
  ),
  gauge: (
    <>
      <path d="M4 17.5a8.75 8.75 0 1 1 16 0" />
      <path d="M12 17.5 15.75 10" />
      <circle cx="12" cy="17.5" r="1.15" fill="currentColor" stroke="none" />
    </>
  ),
  sparkles: (
    <>
      <path d="M12 3.5 13.5 8 18 9.5 13.5 11 12 15.5 10.5 11 6 9.5 10.5 8Z" />
      <path d="M18.5 15.5l.7 2 2 .7-2 .7-.7 2-.7-2-2-.7 2-.7Z" />
    </>
  ),
  /* ── the control plane ──────────────────────────────────────────────────── */
  server: (
    <>
      <rect x="3.25" y="4.25" width="17.5" height="6.5" rx="2" />
      <rect x="3.25" y="13.25" width="17.5" height="6.5" rx="2" />
      <path d="M7 7.5h.01M7 16.5h.01" strokeWidth="2.2" />
      <path d="M11 7.5h6M11 16.5h6" />
    </>
  ),
  engine: (
    <>
      <circle cx="12" cy="12" r="3.25" />
      <path d="M12 2.75v2.5M12 18.75v2.5M2.75 12h2.5M18.75 12h2.5" />
      <path d="M5.45 5.45l1.8 1.8M16.75 16.75l1.8 1.8M5.45 18.55l1.8-1.8M16.75 7.25l1.8-1.8" />
    </>
  ),
  webhook: (
    <>
      <path d="M9.5 20.25a3.5 3.5 0 0 1-3.03-5.25" />
      <path d="M14.5 20.25H9.5" />
      <path d="M17.5 15a3.5 3.5 0 1 1-3-5.2" />
      <path d="M12 4.25a3.5 3.5 0 0 1 3.03 5.25L12 14.75" />
      <path d="M6.47 15 9.5 9.75" />
    </>
  ),
  key: (
    <>
      <circle cx="8" cy="15" r="4.25" />
      <path d="M11 12 20.25 2.75" />
      <path d="M16.5 6.5l2.5 2.5M14 9l2 2" />
    </>
  ),
  puzzle: (
    <>
      <path d="M9.25 4.25h4.5v2.3a1.95 1.95 0 1 0 3.9 0v-2.3h2.1v4.5h-2.3a1.95 1.95 0 1 0 0 3.9h2.3v7.1h-4.5v-2.3a1.95 1.95 0 1 0-3.9 0v2.3h-7.1v-4.5h2.3a1.95 1.95 0 1 0 0-3.9h-2.3v-4.6h4.5" />
    </>
  ),
  activity: (
    <>
      <path d="M2.75 12h3.75l2.5-7 3.5 14 3-9 1.5 2h4.25" />
    </>
  ),
} satisfies Record<string, ReactNode>;

/** The literal names above — `satisfies` keeps them, where a `Record<string, …>` annotation widened them to any string. */
export type IconName = keyof typeof P;

type IconProps = Omit<SVGProps<SVGSVGElement>, 'name'> & {
  name: IconName;
  size?: number;
  strokeWidth?: number;
};

export function Icon({ name, size = 16, strokeWidth = 1.5, ...rest }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {P[name]}
    </svg>
  );
}

/**
 * The brand mark — the real logo, in one place.
 *
 * It stays a single component rather than an `<Image>` at each call site for the
 * ordinary reason — the rail, the site header, the footer, the auth screen and the
 * preview frame all show the same mark, and five copies of a path is five places
 * to forget when it changes.
 *
 * It points at `logo-96.png` (9 KB), not the 1254px master (777 KB), and it is
 * `unoptimized` on purpose. The mark is drawn at 18–30px, so 96px covers a 3×
 * screen. And on Cloudflare Workers `/_next/image` is a pass-through unless an
 * `IMAGES` binding exists (OpenNext: "the original image is returned if
 * `env.IMAGES` is undefined") — there is none, so the optimiser this used to
 * rely on was handing every page the full master. Regenerate the small file
 * from `public/brand/logo.png` whenever the master changes.
 *
 * `aria-hidden` because every call site already has its own label — the mark is
 * never the accessible name of anything.
 */
export function Logomark({ size = 30 }: { size?: number }) {
  const innerSize = Math.max(18, Math.round(size * 0.78));
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className="inline-flex shrink-0 select-none items-center justify-center rounded-in bg-ink-900 shadow-hair ring-1 ring-white/15"
    >
      <Image
        src="/brand/logo-96.png"
        alt=""
        width={innerSize}
        height={innerSize}
        unoptimized
        draggable={false}
        aria-hidden
        className="shrink-0 select-none object-contain"
      />
    </span>
  );
}
