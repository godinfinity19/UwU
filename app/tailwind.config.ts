import type { Config } from 'tailwindcss'

/**
 * «Vision UI Dashboard» design language (ADR-035), implemented from the upstream
 * Creative Tim/Simmmple theme files (see globals.css for the source paths).
 *
 * The scales below are overridden rather than extended, the same technique that
 * carried the previous reskin: remapping Tailwind's own `text-*`, `rounded-*`,
 * `shadow-*` and `font-*` steps onto Vision UI's tokens makes ~90 existing UI
 * files conform without touching their call sites, and makes an off-system value
 * hard to write by accident.
 *
 * RTL via logical utilities (ps/pe/ms/me) + dir="rtl". Vision UI ships its own
 * RTL layout upstream, so nothing in the system fights our direction.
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
        // Vision UI runs an accent PAIR: info blue (brand) and primary violet.
        // `violet`/`sky` map onto the real second accent rather than aliasing.
        brand: {
          DEFAULT: 'rgb(var(--brand) / <alpha-value>)',
          soft: 'rgb(var(--brand-soft) / <alpha-value>)',
          focus: 'rgb(var(--brand-focus) / <alpha-value>)',
          dark: 'rgb(var(--brand-on-dark) / <alpha-value>)',
          violet: 'rgb(var(--brand-2) / <alpha-value>)',
          sky: 'rgb(var(--brand-3) / <alpha-value>)',
        },
        pop: 'rgb(var(--pop) / <alpha-value>)',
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
      backgroundImage: {
        'gradient-brand': 'var(--gradient-brand)',
        'gradient-info': 'var(--gradient-info)',
        'gradient-card': 'var(--gradient-card)',
        'gradient-menu': 'var(--gradient-menu)',
        'gradient-cover': 'var(--gradient-cover)',
      },
      keyframes: {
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

    // --- typography.js. Vision UI's ladder, mapped onto Tailwind's step names
    // so existing call sites land on real Vision UI sizes. Body is 16px here
    // (body2), unlike the previous system's 17px.
    fontSize: {
      '2xs': ['10px', { lineHeight: '1.3' }],
      xs: ['12px', { lineHeight: '1.25' }], // caption
      sm: ['14px', { lineHeight: '1.5' }], // button
      base: ['16px', { lineHeight: '1.6' }], // body2 / h6
      lg: ['20px', { lineHeight: '1.625' }], // body1 / subtitle1 / h5
      xl: ['24px', { lineHeight: '1.375' }], // h4
      '2xl': ['30px', { lineHeight: '1.375' }], // h3
      '3xl': ['36px', { lineHeight: '1.3' }], // h2
      '4xl': ['48px', { lineHeight: '1.25' }], // h1 / d5
      '5xl': ['56px', { lineHeight: '1.2' }], // d4
      '6xl': ['64px', { lineHeight: '1.2' }], // d3
    },
    // Vision UI's weight scale is 300/400/500/700 — there is no 600, so
    // `font-semibold` resolves to 500 (its heading weight) rather than
    // reintroducing a step the system does not have. Buttons get their 700 from
    // `.btn-pop`/`.btn-info` themselves.
    fontWeight: {
      light: '300',
      normal: '400',
      medium: '500',
      semibold: '500',
      bold: '700',
      extrabold: '700',
    },

    // --- borders.js
    borderRadius: {
      none: '0px',
      xs: '2px',
      sm: '4px',
      md: '8px',
      DEFAULT: '12px',
      button: '12px',
      lg: '15px',
      xl: '20px',
      '2xl': '24px',
      '3xl': '24px',
      card: '20px', // the Card component's `xl`
      form: '24px', // inputs
      pill: '9999px',
      full: '9999px',
    },

    // --- boxShadows.js
    boxShadow: {
      none: 'none',
      xs: 'var(--shadow-xs)',
      sm: 'var(--shadow-sm)',
      DEFAULT: 'var(--shadow-md)',
      md: 'var(--shadow-md)',
      lg: 'var(--shadow-lg)',
      xl: 'var(--shadow-xl)',
      inner: 'inset 0 1px 2px 0 rgb(0 0 0 / 0.075)',
      card: 'var(--shadow-card)',
      'card-hover': 'var(--shadow-lg)',
      pop: 'var(--shadow-overlay)',
      overlay: 'var(--shadow-overlay)',
      product: 'var(--shadow-product)',
      glow: 'var(--shadow-glow)',
    },
  },
  plugins: [],
}

export default config
