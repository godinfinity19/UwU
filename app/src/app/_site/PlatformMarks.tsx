'use client';

import { motion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { PLATFORM_MARKS, type PlatformMark } from './content';
import { cn } from '@/lib/cn';
import { EASE } from '@/lib/motion';
import { usePrefs } from '@/lib/prefs';
import { useReduce } from '@/components/motion/reduce';

/**
 * The five platform marks, as tiles.
 *
 * **They are drawn, not imported.** No official logo files ship here: the glyphs
 * below are simplified marks on the product's own 24-grid, in the same weight as
 * every other icon. That is partly consistency — a real Instagram SVG next to
 * hand-drawn UI icons is exactly the mix that makes a considered interface look
 * assembled — and partly that dropping five trademarked SVGs into a repo is a
 * decision with a legal side, not just a visual one. Replace them with licensed
 * renders when the brand assets are cleared; the containers do not change.
 *
 * The "3D" is three flat things stacked: a two-stop gradient (a light source), a
 * white inset line on the top edge (a bevel), and a shadow tinted with the brand
 * hue rather than grey (a coloured object bounces coloured light). No images.
 */

const GLYPHS: Record<PlatformMark['key'], ReactNode> = {
  youtube: (
    <>
      <rect x="2.8" y="5.2" width="18.4" height="13.6" rx="4.2" fill="currentColor" />
      <path d="M10.2 9.1v5.8l5.2-2.9z" fill="#FF2D20" />
    </>
  ),
  facebook: (
    <path
      d="M13.9 20.5v-6.9h2.4l.4-2.9h-2.8V8.9c0-.8.2-1.4 1.4-1.4h1.5V4.9c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v1.9H8.2v2.9h2.4v6.9z"
      fill="currentColor"
    />
  ),
  instagram: (
    <>
      <rect x="4.2" y="4.2" width="15.6" height="15.6" rx="4.8" fill="none" stroke="currentColor" strokeWidth="2.1" />
      <circle cx="12" cy="12" r="3.6" fill="none" stroke="currentColor" strokeWidth="2.1" />
      <circle cx="16.7" cy="7.3" r="1.25" fill="currentColor" />
    </>
  ),
  tiktok: (
    <>
      <path
        d="M13.6 4.6h2.4c.2 1.9 1.3 3.2 3.2 3.4v2.4c-1.2 0-2.3-.3-3.2-1v5.2a4.9 4.9 0 1 1-4.9-4.9c.3 0 .5 0 .8.1v2.5a2.4 2.4 0 1 0 1.7 2.3z"
        fill="#25F4EE"
         opacity="0.9"
        transform="translate(-0.7, -0.6)"
      />
      <path
        d="M14.4 4.9h2.4c.2 1.9 1.3 3.2 3.2 3.4v2.4c-1.2 0-2.3-.3-3.2-1v5.2a4.9 4.9 0 1 1-4.9-4.9c.3 0 .5 0 .8.1v2.5a2.4 2.4 0 1 0 1.7 2.3z"
        fill="#FE2C55"
        opacity="0.9"
        transform="translate(0.7, 0.6)"
      />
      <path
        d="M14 4.7h2.4c.2 1.9 1.3 3.2 3.2 3.4v2.4c-1.2 0-2.3-.3-3.2-1v5.2a4.9 4.9 0 1 1-4.9-4.9c.3 0 .5 0 .8.1v2.5a2.4 2.4 0 1 0 1.7 2.3z"
        fill="currentColor"
      />
    </>
  ),
  snapchat: (
    <path
      d="M12 4.3c2.3 0 3.6 1.7 3.6 3.9 0 .8-.1 1.6-.1 1.9.3.2.9.1 1.4-.1.5-.2 1 .5.4.9-.5.4-1.5.6-1.5 1.1 0 .8 2.1 2.6 3.2 2.9.5.1.4.7-.1.9-.7.3-1.6.2-1.8.6-.2.4-.1 1-.7 1-.5 0-1.3-.4-2.2-.4-1 0-1.4 1-2.2 1s-1.2-1-2.2-1c-.9 0-1.7.4-2.2.4-.6 0-.5-.6-.7-1-.2-.4-1.1-.3-1.8-.6-.5-.2-.6-.8-.1-.9 1.1-.3 3.2-2.1 3.2-2.9 0-.5-1-.7-1.5-1.1-.6-.4-.1-1.1.4-.9.5.2 1.1.3 1.4.1 0-.3-.1-1.1-.1-1.9 0-2.2 1.3-3.9 3.6-3.9z"
      fill="currentColor"
    />
  ),
};

const SURFACE_3D: Record<
  PlatformMark['key'],
  { face: string; wall: string; glow: string; glyphShadow: string }
> = {
  youtube: {
    face: 'radial-gradient(110% 90% at 28% 18%, #FF7A70 0%, #FF3B30 45%, #B8140C 100%)',
    wall: 'linear-gradient(180deg, #9E110A 0%, #5E0704 100%)',
    glow: 'rgba(255, 59, 48, 0.42)',
    glyphShadow: '0 3px 5px rgba(94, 7, 4, 0.55)',
  },
  facebook: {
    face: 'radial-gradient(110% 90% at 28% 18%, #6EAAFF 0%, #1877F2 48%, #0A469E 100%)',
    wall: 'linear-gradient(180deg, #093D8B 0%, #052354 100%)',
    glow: 'rgba(24, 119, 242, 0.42)',
    glyphShadow: '0 3px 5px rgba(5, 35, 84, 0.55)',
  },
  instagram: {
    face: 'radial-gradient(115% 105% at 26% 85%, #FFDD55 0%, #FF543E 32%, #D82B7E 64%, #5B37EB 100%)',
    wall: 'linear-gradient(180deg, #7A1C54 0%, #3A125E 100%)',
    glow: 'rgba(216, 43, 126, 0.42)',
    glyphShadow: '0 3px 5px rgba(58, 18, 94, 0.55)',
  },
  tiktok: {
    face: 'radial-gradient(110% 90% at 28% 18%, #383642 0%, #19181E 52%, #0B0A0E 100%)',
    wall: 'linear-gradient(135deg, #009E99 0%, #09080C 50%, #9E112F 100%)',
    glow: 'rgba(254, 44, 85, 0.34)',
    glyphShadow: '0 3px 6px rgba(0, 0, 0, 0.7)',
  },
  snapchat: {
    face: 'radial-gradient(110% 90% at 28% 18%, #FFF78A 0%, #FFFC00 45%, #E0B800 100%)',
    wall: 'linear-gradient(180deg, #B89000 0%, #7A5E00 100%)',
    glow: 'rgba(235, 198, 0, 0.42)',
    glyphShadow: '0 2px 4px rgba(122, 94, 0, 0.38)',
  },
};

export function PlatformGlyph({ mark, size }: { mark: PlatformMark; size: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden focusable="false" className="shrink-0">
      {GLYPHS[mark.key]}
    </svg>
  );
}

/**
 * True 3D sculpted squircle icon with extruded bottom/side wall, dome lighting,
 * glossy top specular reflection, and 3D embossed glyph.
 */
export function PlatformTile({
  mark,
  size,
  spin = 0,
  className,
}: {
  mark: PlatformMark;
  size: number;
  spin?: number;
  className?: string;
}) {
  const s3d = SURFACE_3D[mark.key];
  const radius = Math.round(size * 0.29);
  const depth = Math.max(3, Math.round(size * 0.085));
  const glyphSize = Math.round(size * 0.54);

  return (
    <span
      aria-hidden
      className={cn('relative inline-grid place-items-center select-none', className)}
      style={{
        width: size,
        height: size,
        transform: `perspective(${size * 5}px) rotateX(11deg) rotateY(${spin ? (spin > 20 ? -8 : 8) : -6}deg) rotateZ(${spin * 0.18}deg)`,
        transformStyle: 'preserve-3d',
      }}
    >
      {/* 1 · 3D Extruded Bottom/Side Base Wall + Ambient Colored Floor Shadow */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0"
        style={{
          borderRadius: radius,
          background: s3d.wall,
          transform: `translateY(${depth}px) scale(0.985)`,
          boxShadow: `0 ${Math.round(size * 0.22)}px ${Math.round(size * 0.38)}px -${Math.round(size * 0.08)}px ${s3d.glow}, 0 ${Math.round(size * 0.09)}px ${Math.round(size * 0.16)}px rgba(14,13,16,0.34)`,
        }}
      />

      {/* 2 · 3D Sculpted Cushion Body */}
      <span
        aria-hidden
        className="relative grid h-full w-full place-items-center overflow-hidden"
        style={{
          borderRadius: radius,
          background: s3d.face,
          boxShadow:
            'inset 0 2px 3px rgba(255,255,255,0.68), inset 0 -3px 6px rgba(0,0,0,0.34), inset 1.5px 0 2px rgba(255,255,255,0.25)',
          color: mark.ink ? '#18171A' : '#FFFFFF',
        }}
      >
        {/* 3 · Glossy Top Dome Specular Highlight */}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-[8%] top-[4%] h-[42%] rounded-full"
          style={{
            background:
              'linear-gradient(180deg, rgba(255,255,255,0.48) 0%, rgba(255,255,255,0.03) 100%)',
          }}
        />

        {/* 4 · 3D Embossed Brand Glyph */}
        <span
          className="relative grid place-items-center"
          style={{
            filter: `drop-shadow(${s3d.glyphShadow})`,
            transform: 'translateY(-1px)',
          }}
        >
          <svg
            viewBox="0 0 24 24"
            width={glyphSize}
            height={glyphSize}
            aria-hidden
            focusable="false"
          >
            {GLYPHS[mark.key]}
          </svg>
        </span>
      </span>
    </span>
  );
}

/**
 * Containerless, free-floating social media icon ("على الهواء بدون حاوية")
 * with a live animated multi-stop color gradient flowing inside the glyph paths
 * based on each platform's signature brand palette and color derivatives.
 */
export function FloatingBrandIcon({
  mark,
  size,
  className,
}: {
  mark: PlatformMark;
  size: number;
  className?: string;
}) {
  const gradId = `uwu-brand-grad-${mark.key}`;
  const subGradId = `uwu-brand-sub-${mark.key}`;

  const shadowMap: Record<PlatformMark['key'], string> = {
    youtube: 'drop-shadow(0 12px 20px rgba(255, 45, 32, 0.36)) drop-shadow(0 3px 6px rgba(184, 20, 12, 0.28))',
    facebook: 'drop-shadow(0 12px 20px rgba(24, 119, 242, 0.38)) drop-shadow(0 3px 6px rgba(10, 70, 158, 0.28))',
    instagram: 'drop-shadow(0 12px 20px rgba(225, 48, 108, 0.38)) drop-shadow(0 3px 6px rgba(131, 58, 180, 0.28))',
    tiktok: 'drop-shadow(0 12px 20px rgba(254, 44, 85, 0.34)) drop-shadow(-3px -3px 12px rgba(37, 244, 238, 0.32))',
    snapchat: 'drop-shadow(0 12px 20px rgba(255, 184, 0, 0.44)) drop-shadow(0 3px 6px rgba(180, 120, 0, 0.28))',
  };

  return (
    <span
      aria-hidden
      className={cn('relative inline-grid place-items-center select-none', className)}
      style={{
        width: size,
        height: size,
        filter: shadowMap[mark.key],
      }}
    >
      <svg
        viewBox="0 0 24 24"
        width={size}
        height={size}
        aria-hidden
        focusable="false"
        className="overflow-visible"
      >
        <defs>
          {mark.key === 'youtube' && (
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FF1744">
                <animate
                  attributeName="stop-color"
                  values="#FF1744;#FF6B5B;#D50000;#FF3B30;#FF1744"
                  dur="4.2s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="50%" stopColor="#FF3B30">
                <animate
                  attributeName="stop-color"
                  values="#FF3B30;#FF1744;#FF8A70;#C8102E;#FF3B30"
                  dur="4.2s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="100%" stopColor="#B8140C">
                <animate
                  attributeName="stop-color"
                  values="#B8140C;#FF3B30;#FF1744;#8E0F0B;#B8140C"
                  dur="4.2s"
                  repeatCount="indefinite"
                />
              </stop>
            </linearGradient>
          )}

          {mark.key === 'facebook' && (
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#00C6FF">
                <animate
                  attributeName="stop-color"
                  values="#00C6FF;#1877F2;#0A469E;#54B6FF;#00C6FF"
                  dur="4.5s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="52%" stopColor="#1877F2">
                <animate
                  attributeName="stop-color"
                  values="#1877F2;#54B6FF;#1877F2;#0052D4;#1877F2"
                  dur="4.5s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="100%" stopColor="#0A3F99">
                <animate
                  attributeName="stop-color"
                  values="#0A3F99;#00C6FF;#1877F2;#0A3F99"
                  dur="4.5s"
                  repeatCount="indefinite"
                />
              </stop>
            </linearGradient>
          )}

          {mark.key === 'instagram' && (
            <linearGradient id={gradId} x1="0%" y1="100%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#FFDD55">
                <animate
                  attributeName="stop-color"
                  values="#FFDD55;#FF543E;#E1306C;#833AB4;#FFDD55"
                  dur="4.8s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="35%" stopColor="#FF543E">
                <animate
                  attributeName="stop-color"
                  values="#FF543E;#E1306C;#833AB4;#FFDD55;#FF543E"
                  dur="4.8s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="70%" stopColor="#E1306C">
                <animate
                  attributeName="stop-color"
                  values="#E1306C;#833AB4;#5B51D8;#FF543E;#E1306C"
                  dur="4.8s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="100%" stopColor="#5B51D8">
                <animate
                  attributeName="stop-color"
                  values="#5B51D8;#FFDD55;#E1306C;#5B51D8"
                  dur="4.8s"
                  repeatCount="indefinite"
                />
              </stop>
            </linearGradient>
          )}

          {mark.key === 'tiktok' && (
            <>
              <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
                <stop offset="0%" stopColor="#25F4EE">
                  <animate
                    attributeName="stop-color"
                    values="#25F4EE;#FE2C55;#18171A;#25F4EE"
                    dur="3.8s"
                    repeatCount="indefinite"
                  />
                </stop>
                <stop offset="50%" stopColor="#18171A">
                  <animate
                    attributeName="stop-color"
                    values="#18171A;#25F4EE;#FE2C55;#18171A"
                    dur="3.8s"
                    repeatCount="indefinite"
                  />
                </stop>
                <stop offset="100%" stopColor="#FE2C55">
                  <animate
                    attributeName="stop-color"
                    values="#FE2C55;#18171A;#25F4EE;#FE2C55"
                    dur="3.8s"
                    repeatCount="indefinite"
                  />
                </stop>
              </linearGradient>
              <linearGradient id={subGradId} x1="0%" y1="100%" x2="100%" y2="0%">
                <stop offset="0%" stopColor="#00F2FE" />
                <stop offset="100%" stopColor="#25F4EE" />
              </linearGradient>
            </>
          )}

          {mark.key === 'snapchat' && (
            <linearGradient id={gradId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#FFF978">
                <animate
                  attributeName="stop-color"
                  values="#FFF978;#FFFC00;#FFB800;#FFE73A;#FFF978"
                  dur="4.2s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="52%" stopColor="#FFFC00">
                <animate
                  attributeName="stop-color"
                  values="#FFFC00;#FFB800;#FFF978;#FF9900;#FFFC00"
                  dur="4.2s"
                  repeatCount="indefinite"
                />
              </stop>
              <stop offset="100%" stopColor="#FF9500">
                <animate
                  attributeName="stop-color"
                  values="#FF9500;#FFE73A;#FF9500;#D97706;#FF9500"
                  dur="4.2s"
                  repeatCount="indefinite"
                />
              </stop>
            </linearGradient>
          )}
        </defs>

        {mark.key === 'youtube' && (
          <>
            <rect x="1.8" y="4.2" width="20.4" height="15.6" rx="5" fill={`url(#${gradId})`} />
            <path d="M9.8 8.6v6.8l6-3.4z" fill="#FFFFFF" />
          </>
        )}

        {mark.key === 'facebook' && (
          <path
            d="M14.2 21.5v-7.7h2.7l.45-3.2h-3.15V8.5c0-.9.25-1.55 1.55-1.55h1.65V4.05c-.35-.05-1.35-.15-2.55-.15-2.55 0-4.3 1.55-4.3 4.4v2.1H7.8v3.2h2.75v7.7z"
            fill={`url(#${gradId})`}
          />
        )}

        {mark.key === 'instagram' && (
          <>
            <rect
              x="2.8"
              y="2.8"
              width="18.4"
              height="18.4"
              rx="5.6"
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth="2.5"
            />
            <circle
              cx="12"
              cy="12"
              r="4.3"
              fill="none"
              stroke={`url(#${gradId})`}
              strokeWidth="2.5"
            />
            <circle cx="17.5" cy="6.5" r="1.45" fill={`url(#${gradId})`} />
          </>
        )}

        {mark.key === 'tiktok' && (
          <>
            <path
              d="M13.5 3.6h2.7c.2 2.1 1.45 3.55 3.55 3.8v2.7c-1.35 0-2.55-.35-3.55-1.1v5.8a5.45 5.45 0 1 1-5.45-5.45c.35 0 .6 0 .9.1v2.8a2.7 2.7 0 1 0 1.85 2.55z"
              fill={`url(#${subGradId})`}
              opacity="0.92"
              transform="translate(-0.95, -0.75)"
            />
            <path
              d="M14.5 4.0h2.7c.2 2.1 1.45 3.55 3.55 3.8v2.7c-1.35 0-2.55-.35-3.55-1.1v5.8a5.45 5.45 0 1 1-5.45-5.45c.35 0 .6 0 .9.1v2.8a2.7 2.7 0 1 0 1.85 2.55z"
              fill="#FE2C55"
              opacity="0.92"
              transform="translate(0.95, 0.75)"
            />
            <path
              d="M14 3.8h2.7c.2 2.1 1.45 3.55 3.55 3.8v2.7c-1.35 0-2.55-.35-3.55-1.1v5.8a5.45 5.45 0 1 1-5.45-5.45c.35 0 .6 0 .9.1v2.8a2.7 2.7 0 1 0 1.85 2.55z"
              fill={`url(#${gradId})`}
            />
          </>
        )}

        {mark.key === 'snapchat' && (
          <path
            d="M12 3.2c2.65 0 4.15 1.95 4.15 4.5 0 .9-.1 1.85-.1 2.2.35.25 1.05.1 1.6-.1.6-.25 1.15.55.45 1.05-.55.45-1.7.7-1.7 1.25 0 .9 2.4 3 3.7 3.35.55.1.45.8-.1 1.05-.8.35-1.85.25-2.05.7-.25.45-.1 1.15-.8 1.15-.55 0-1.5-.45-2.55-.45-1.15 0-1.6 1.15-2.55 1.15s-1.4-1.15-2.55-1.15c-1.05 0-2 .45-2.55.45-.7 0-.55-.7-.8-1.15-.2-.45-1.25-.35-2.05-.7-.55-.25-.65-.95-.1-1.05 1.3-.35 3.7-2.45 3.7-3.35 0-.55-1.15-.8-1.7-1.25-.7-.5-.15-1.3.45-1.05.55.2 1.25.35 1.6.1 0-.35-.1-1.3-.1-2.2 0-2.55 1.5-4.5 4.15-4.5z"
            fill={`url(#${gradId})`}
            stroke="#9A6B00"
            strokeWidth="0.95"
            strokeLinejoin="round"
          />
        )}
      </svg>
    </span>
  );
}

const BOX_W = 600;
const BOX_H = 260;
const MARK_LG = 54;
const MARK_SM = 48;

export const HERO_MARK_W = 320;
export const HERO_MARK = 200;

/**
 * Wide, open perimeter coordinates around the central UwUMat9 logo so the 5
 * containerless icons float freely in open air and NEVER overlap the logo or text.
 */
const CLUSTER: {
  i: number;
  start: string;
  top: string;
  size: number;
  spin: number;
  driftX: number[];
  driftY: number[];
  driftRot: number[];
  duration: number;
}[] = [
  {
    i: 0, // Facebook — upper inner-right
    start: '76%',
    top: '16%',
    size: MARK_LG,
    spin: -8,
    driftX: [0, 10, -7, 12, -8, 0],
    driftY: [0, -10, 6, -9, 7, 0],
    driftRot: [0, 6, -5, 7, -4, 0],
    duration: 9.4,
  },
  {
    i: 1, // YouTube — upper outer-left
    start: '13%',
    top: '20%',
    size: MARK_LG,
    spin: 10,
    driftX: [0, -12, 8, -7, 10, 0],
    driftY: [0, 9, -12, 6, -9, 0],
    driftRot: [0, -7, 5, -6, 4, 0],
    duration: 10.8,
  },
  {
    i: 2, // Instagram — mid outer-right
    start: '89%',
    top: '50%',
    size: MARK_LG,
    spin: 12,
    driftX: [0, -9, 11, -10, 7, 0],
    driftY: [0, -10, -4, 10, -7, 0],
    driftRot: [0, 8, -6, 5, -7, 0],
    duration: 8.7,
  },
  {
    i: 3, // TikTok — lower outer-right
    start: '78%',
    top: '82%',
    size: MARK_SM,
    spin: -12,
    driftX: [0, 10, -8, 7, -9, 0],
    driftY: [0, 8, -10, 6, -8, 0],
    driftRot: [0, -6, 7, -5, 6, 0],
    duration: 11.5,
  },
  {
    i: 4, // Snapchat — lower outer-left
    start: '18%',
    top: '78%',
    size: MARK_SM,
    spin: 8,
    driftX: [0, -10, 10, -7, 8, 0],
    driftY: [0, -9, 7, -11, 6, 0],
    driftRot: [0, 7, -7, 6, -5, 0],
    duration: 10.1,
  },
];

const OPEN = 0.45;
const FLY = 0.85;
const STAGGER = 0.11;
const SETTLED = OPEN + (5 - 1) * STAGGER + FLY;

export function HeroCluster({
  children,
  activeKey,
  onSelectPlatform,
}: {
  children: ReactNode;
  activeKey?: PlatformMark['key'] | null;
  onSelectPlatform?: (mark: PlatformMark) => void;
}) {
  const reduce = useReduce();
  const { dir, locale } = usePrefs();
  const isAr = locale === 'ar';
  const box = useRef<HTMLDivElement>(null);

  const [floating, setFloating] = useState(false);
  useEffect(() => {
    if (reduce) {
      setFloating(true);
      return;
    }
    const id = window.setTimeout(() => setFloating(true), SETTLED * 1000);
    return () => window.clearTimeout(id);
  }, [reduce]);

  const [size, setSize] = useState({ w: BOX_W, h: BOX_H });
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const read = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    read();
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const sign = dir === 'rtl' ? 1 : -1;

  return (
    <div
      ref={box}
      className="relative mx-auto grid h-[196px] w-full max-w-[600px] place-items-center sm:h-[260px]"
    >
      <span aria-hidden className="hero-rings pointer-events-none absolute inset-0 hidden sm:block" />

      {CLUSTER.map((slot) => {
        const mark = PLATFORM_MARKS[slot.i];
        if (!mark) return null;

        const dx = sign * (parseFloat(slot.start) / 100 - 0.5) * size.w;
        const dy = (0.5 - parseFloat(slot.top) / 100) * size.h;
        const isSelected = activeKey === mark.key;

        return (
          <motion.button
            key={mark.key}
            type="button"
            onClick={() => onSelectPlatform?.(mark)}
            aria-label={
              isAr
                ? `معاينة سيناريو الأتمتة لمنصة ${mark.label}`
                : `Simulate ${mark.label} automation pipeline`
            }
            aria-pressed={isSelected}
            className="group/mark pointer-events-auto absolute z-20 hidden cursor-pointer rounded-full p-1.5 outline-offset-4 sm:block"
            style={{
              insetInlineStart: slot.start,
              top: slot.top,
              marginInlineStart: -slot.size / 2,
              marginTop: -slot.size / 2,
            }}
            data-reveal
            whileHover={{ scale: 1.24, zIndex: 30 }}
            whileTap={{ scale: 0.92 }}
            initial={{ opacity: 0, scale: 0.2, x: dx, y: dy, rotate: 0 }}
            animate={
              reduce
                ? { x: 0, y: 0, scale: isSelected ? 1.18 : 1, rotate: 0, opacity: 1 }
                : floating
                  ? {
                      x: slot.driftX,
                      y: slot.driftY,
                      rotate: slot.driftRot,
                      scale: isSelected ? 1.22 : [1, 1.08, 0.96, 1.05, 1],
                      opacity: 1,
                    }
                  : { x: 0, y: 0, scale: 1, rotate: 0, opacity: 1 }
            }
            transition={
              reduce
                ? { duration: 0.2 }
                : floating
                  ? {
                      duration: slot.duration,
                      ease: 'easeInOut',
                      repeat: Infinity,
                      delay: slot.i * 0.18,
                    }
                  : { duration: FLY, ease: EASE, delay: OPEN + slot.i * STAGGER }
            }
          >
            {isSelected ? (
              <span
                aria-hidden
                className="pointer-events-none absolute -inset-1.5 animate-ping rounded-full opacity-35"
                style={{ backgroundColor: mark.color }}
              />
            ) : null}
            <FloatingBrandIcon mark={mark} size={slot.size} />
            <span className="pointer-events-none absolute -bottom-5 left-1/2 -translate-x-1/2 whitespace-nowrap rounded-full border border-ink-200 bg-white/95 px-2 py-0.5 font-mono text-mono-xs font-semibold text-ink-900 opacity-0 shadow-hair transition-opacity duration-150 group-hover/mark:opacity-100">
              {mark.label}
            </span>
          </motion.button>
        );
      })}

      <div className="relative z-10">
        <motion.span
          aria-hidden
          className="pointer-events-none absolute left-1/2 top-1/2 h-[300px] w-[400px] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background:
              'radial-gradient(50% 50% at 50% 50%, rgba(217,84,43,0.18) 0%, rgba(255,138,92,0.08) 42%, transparent 72%)',
          }}
          animate={
            reduce
              ? { x: '-50%', y: '-50%', scale: 1, opacity: 0.68 }
              : floating
                ? { x: '-50%', y: '-50%', scale: [1, 1.05, 1], opacity: [0.6, 0.82, 0.6] }
                : { x: '-50%', y: '-50%', scale: [0.8, 1.14, 1], opacity: [0.28, 1, 0.6] }
          }
          transition={
            reduce
              ? { duration: 0 }
              : floating
                ? { duration: 7.4, ease: EASE, repeat: Infinity }
                : { duration: SETTLED, ease: EASE }
          }
        />

        <motion.div
          data-reveal
          className="relative"
          initial={{ opacity: 0, scale: 0.72 }}
          animate={reduce ? { opacity: 1, scale: 1 } : { opacity: 1, scale: [0.72, 1.08, 0.98, 1] }}
          transition={
            reduce
              ? { duration: 0 }
              : {
                  duration: 0.94,
                  ease: EASE,
                  opacity: { duration: 0.22, ease: EASE },
                  scale: { duration: 0.94, times: [0, 0.55, 0.8, 1], ease: EASE },
                }
          }
        >
          {children}
        </motion.div>
      </div>
    </div>
  );
}
