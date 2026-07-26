import type { Config } from 'tailwindcss'

// «Raw Studio» Neo-Brutalist design language (ADR-031): flat tokens, ink
// borders, hard offset shadows. RTL via logical utilities (ps/pe/ms/me) + dir="rtl".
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
        border: 'rgb(var(--border) / <alpha-value>)',
        ink: 'rgb(var(--ink) / <alpha-value>)',
        muted: 'rgb(var(--muted) / <alpha-value>)',
        fg: 'rgb(var(--fg) / <alpha-value>)',
        brand: {
          DEFAULT: 'rgb(var(--brand) / <alpha-value>)',
          soft: 'rgb(var(--brand-soft) / <alpha-value>)',
          // Companions — violet-400 / pink pop.
          violet: 'rgb(var(--brand-2) / <alpha-value>)',
          sky: 'rgb(var(--brand-3) / <alpha-value>)',
        },
        pop: 'rgb(var(--pop) / <alpha-value>)',
        success: 'rgb(var(--success) / <alpha-value>)',
        warning: 'rgb(var(--warning) / <alpha-value>)',
        danger: 'rgb(var(--danger) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-mono)', 'ui-monospace', 'monospace'],
      },
      borderRadius: {
        card: '0.875rem',
      },
      boxShadow: {
        // Hard offset shadows only (bottom-start: the app is RTL). These mirror
        // --shadow-card / --shadow-card-hover in globals.css at smaller sizes
        // for non-card elements (chips, small buttons, toggles).
        card: '-3px 3px 0 rgb(var(--shadow-ink))',
        'card-hover': '-5px 5px 0 rgb(var(--shadow-ink))',
        pop: '-8px 8px 0 rgb(var(--shadow-ink))',
        // The yellow signature shadow — the brutalist "glow".
        glow: '-4px 4px 0 rgb(var(--pop))',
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
        // Slow rotation for the 3D poster fallback ring (no WebGL needed).
        'spin-slow': {
          from: { transform: 'rotate(0deg)' },
          to: { transform: 'rotate(360deg)' },
        },
        // Gentle breathing halo for a single focal element (never body text).
        'pulse-glow': {
          '0%, 100%': { opacity: '0.55', transform: 'scale(1)' },
          '50%': { opacity: '0.9', transform: 'scale(1.05)' },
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
  },
  plugins: [],
}

export default config
