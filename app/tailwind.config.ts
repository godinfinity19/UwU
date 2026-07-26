import type { Config } from 'tailwindcss'

/**
 * «Apple» design language (ADR-033), implemented from `apple.design.md`.
 *
 * The scales below are overridden rather than extended on purpose: remapping
 * Tailwind's own `text-*`, `rounded-*`, `shadow-*` and `font-*` steps onto the
 * spec's tokens makes ~90 existing UI files conform without touching their call
 * sites, and makes it structurally hard to reintroduce a value the spec forbids
 * (a 16px body, a card shadow, a mid-weight 500, a stray radius).
 *
 * RTL via logical utilities (ps/pe/ms/me) + dir="rtl".
 */
const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Semantic tokens (CSS variables defined in globals.css).
        bg: 'rgb(var(--bg) / <alpha-value>)',
        surface: 'rgb(var(--surface) / <alpha-value>)',
        card: 'rgb(var(--card) / <alpha-value>)',
        card2: 'rgb(var(--card-2) / <alpha-value>)',
        tile: 'rgb(var(--tile-dark) / <alpha-value>)',
        border: 'rgb(var(--border) / <alpha-value>)',
        divider: 'rgb(var(--divider) / <alpha-value>)',
        ink: 'rgb(var(--ink) / <alpha-value>)',
        muted: {
          DEFAULT: 'rgb(var(--muted) / <alpha-value>)',
          strong: 'rgb(var(--muted-strong) / <alpha-value>)',
        },
        fg: 'rgb(var(--fg) / <alpha-value>)',
        // The single accent. `violet`/`sky` alias it so legacy call sites can
        // never resurrect a second brand colour.
        brand: {
          DEFAULT: 'rgb(var(--brand) / <alpha-value>)',
          soft: 'rgb(var(--brand-soft) / <alpha-value>)',
          focus: 'rgb(var(--brand-focus) / <alpha-value>)',
          dark: 'rgb(var(--brand-on-dark) / <alpha-value>)',
          violet: 'rgb(var(--brand-2) / <alpha-value>)',
          sky: 'rgb(var(--brand-3) / <alpha-value>)',
        },
        pop: 'rgb(var(--pop) / <alpha-value>)',
        // Status: AA-safe text tone + the vivid fill for dots/bars/charts.
        success: {
          DEFAULT: 'rgb(var(--success) / <alpha-value>)',
          fill: 'rgb(var(--success-fill) / <alpha-value>)',
        },
        warning: {
          DEFAULT: 'rgb(var(--warning) / <alpha-value>)',
          fill: 'rgb(var(--warning-fill) / <alpha-value>)',
        },
        danger: {
          DEFAULT: 'rgb(var(--danger) / <alpha-value>)',
          fill: 'rgb(var(--danger-fill) / <alpha-value>)',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        display: ['var(--font-display)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      keyframes: {
        // Animates the standalone `translate` property (not `transform`) so it
        // composes with Tailwind rotate/translate utilities instead of clobbering them.
        float: {
          '0%, 100%': { translate: '0 0' },
          '50%': { translate: '0 -10px' },
        },
        shimmer: {
          '0%': { backgroundPosition: '-200% 0' },
          '100%': { backgroundPosition: '200% 0' },
        },
        'spin-slow': {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(360deg)' },
        },
        'pulse-glow': {
          '0%, 100%': { opacity: '0.55' },
          '50%': { opacity: '0.9' },
        },
      },
      animation: {
        float: 'float 6s ease-in-out infinite',
        'float-slow': 'float 9s ease-in-out infinite',
        shimmer: 'shimmer 2.6s linear infinite',
        'spin-slow': 'spin-slow 24s linear infinite',
        'pulse-glow': 'pulse-glow 5s ease-in-out infinite',
      },
    },

    // --- Spec §Typography: the full ladder, replacing Tailwind's defaults so
    // `text-base` IS the spec's 17px body. Line heights are the spec's, with
    // the -0.03 adjustment it prescribes when substituting Inter for SF Pro.
    // Letter-spacing is deliberately NOT baked in here: Apple's negative
    // tracking is calibrated for Latin, and this app's flow is Arabic (a
    // connected script that negative tracking damages). `.ltr` and the
    // `tracking-*` steps below restore it on Latin/numeric runs.
    fontSize: {
      '2xs': ['10px', { lineHeight: '1.3' }], // micro-legal
      xs: ['12px', { lineHeight: '1.2' }], // fine-print, nav-link
      sm: ['14px', { lineHeight: '1.43' }], // caption, button-utility
      base: ['17px', { lineHeight: '1.44' }], // body — the signature 17px
      lg: ['21px', { lineHeight: '1.19' }], // tagline
      xl: ['24px', { lineHeight: '1.5' }], // lead-airy
      '2xl': ['28px', { lineHeight: '1.14' }], // lead
      '3xl': ['34px', { lineHeight: '1.2' }], // display-md
      '4xl': ['40px', { lineHeight: '1.1' }], // display-lg
      '5xl': ['56px', { lineHeight: '1.07' }], // hero-display
      '6xl': ['56px', { lineHeight: '1.07' }],
    },
    letterSpacing: {
      tighter: '-0.374px',
      tight: '-0.28px',
      normal: '0',
      wide: '0.196px',
      wider: '0.231px',
    },
    // Spec: the ladder is 300 / 400 / 600 / 700 — weight 500 is deliberately
    // absent, so `font-medium` resolves to 600 rather than reintroducing it.
    fontWeight: {
      light: '300',
      normal: '400',
      medium: '600',
      semibold: '600',
      bold: '700',
    },

    // --- Spec §Shapes: 0 / 5 / 8 / 11 / 18 / pill. The xl–3xl steps collapse
    // onto 18px so "don't mix radii grammars" holds without auditing every file.
    borderRadius: {
      none: '0px',
      xs: '5px',
      sm: '8px',
      DEFAULT: '8px',
      md: '11px',
      lg: '18px',
      xl: '18px',
      '2xl': '18px',
      '3xl': '18px',
      card: '18px', // store-utility-card
      pill: '9999px',
      full: '9999px',
    },

    // --- Spec §Elevation: exactly ONE shadow, reserved for product imagery.
    // Card/button steps resolve to `none`; `overlay` is the one documented
    // extension (the spec has no modal, and a bare hairline reads as flat
    // against the card beneath it).
    boxShadow: {
      none: 'none',
      sm: 'none',
      DEFAULT: 'none',
      md: 'none',
      lg: 'none',
      xl: 'none',
      inner: 'none',
      card: 'none',
      'card-hover': 'none',
      glow: 'none',
      pop: 'var(--shadow-overlay)',
      overlay: 'var(--shadow-overlay)',
      product: 'var(--shadow-product)',
    },
  },
  plugins: [],
}

export default config
