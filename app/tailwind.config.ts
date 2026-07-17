import type { Config } from 'tailwindcss'

// Light, card-based design language for the Reels Factory dashboard.
// RTL is handled via logical utilities (ps/pe/ms/me/start/end) + dir="rtl".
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
        muted: 'rgb(var(--muted) / <alpha-value>)',
        fg: 'rgb(var(--fg) / <alpha-value>)',
        brand: {
          DEFAULT: 'rgb(var(--brand) / <alpha-value>)',
          soft: 'rgb(var(--brand-soft) / <alpha-value>)',
          // Gradient companions (blue → violet → sky) — see --gradient-brand.
          violet: 'rgb(var(--brand-2) / <alpha-value>)',
          sky: 'rgb(var(--brand-3) / <alpha-value>)',
        },
        success: 'rgb(var(--success) / <alpha-value>)',
        warning: 'rgb(var(--warning) / <alpha-value>)',
        danger: 'rgb(var(--danger) / <alpha-value>)',
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        card: '1rem',
      },
      boxShadow: {
        // Depth on a dark background comes from near-black ambient shadows.
        // Mirrors --shadow-card / --shadow-card-hover in globals.css.
        card: '0 1px 2px rgb(0 0 0 / 0.35), 0 6px 16px -6px rgb(0 0 0 / 0.5)',
        // Hover state of .card — deeper black + a restrained brand halo.
        'card-hover':
          '0 2px 6px rgb(0 0 0 / 0.45), 0 18px 40px -14px rgb(var(--brand) / 0.35)',
        pop: '0 16px 44px rgb(0 0 0 / 0.60)',
        // Brand-colored halo for gradient surfaces (hero, icon tiles). Restrained
        // so it reads as a focal accent, not a wash.
        glow: '0 8px 30px -10px rgb(var(--brand) / 0.45)',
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
