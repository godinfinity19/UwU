import type { Config } from 'tailwindcss';

/**
 * ════════════════════════════════════════════════════════════════════════════
 *  app/tailwind.config.ts  —  the transplanted design tokens + the legacy bridge
 * ════════════════════════════════════════════════════════════════════════════
 *
 * This file replaces the «Vision UI» config wholesale. It is the incoming design
 * system's own config, plus one `LEGACY BRIDGE` block per scale.
 *
 * ── why a bridge at all ─────────────────────────────────────────────────────
 * The survey found 185 distinct dead classes across 1,222 occurrences in 56 files.
 * Group B alone — 103 classes, 715 occurrences — is the old project's *entire*
 * semantic palette (`bg` `fg` `muted` `card2` `surface` `border` `divider` `brand`
 * `success` `warning` `danger` …), and there is no mechanical mapping from it onto
 * `paper/canvas/ink-N/brand-N`. `text-muted` → which of `ink-400`, `ink-500`,
 * `ink-600`? That is 715 judgement calls, i.e. 715 chances to be wrong.
 *
 * A bridge is one chance. Every legacy alias below points at a **new** value, so
 * the old *look* survives nowhere — only the old *plumbing* does. The pixels all
 * change; the class names are just wiring.
 *
 * ── the rule for anything written from now on ───────────────────────────────
 * New code uses the canonical scales ONLY. The legacy blocks are marked, and they
 * are a migration aid with an expiry date, not part of the system. If you find
 * yourself reaching for `text-base` or `bg-muted` in a new file, you are reaching
 * into the wrong half of this file.
 *
 * ── what was deliberately NOT bridged ───────────────────────────────────────
 * `ink`, `card` and `tile` — see the three notes below. Each is a collision that a
 * bridge would make *worse* than a dead class, because a dead class renders
 * nothing (loud, findable) while a wrong one renders something (silent).
 */

const config: Config = {
  content: ['./src/**/*.{ts,tsx}'],
  future: { hoverOnlyWhenSupported: true },
  theme: {
    // ── SPACING ────────────────────────────────────────────────────────────
    spacing: {
      0: '0px',
      px: '1px',
      hair: '2px',
      rail: '3px',
      1: '4px',
      2: '8px',
      3: '12px',
      4: '16px',
      5: '20px',
      6: '24px',
      8: '32px',
      10: '40px',
      14: '56px',
      /* section rhythm — 4px-base multiples used only between page sections */
      16: '64px',
      20: '80px',
      28: '112px',

      /* ── LEGACY BRIDGE · spacing ──────────────────────────────────────────
         Kills all 71 Group A casualties (382 occurrences), 0 file edits.

         Half-steps were roughly a third of Group A on their own — `gap-1.5` (34×),
         `h-3.5`/`w-3.5` (27× each), `py-2.5`, `mt-0.5`, `px-1.5` … The canonical
         scale has no fractional steps by design; these exist only so the 56 legacy
         files keep rendering. Values are Tailwind's own, so nothing shifts. */
      0.5: '2px',
      1.5: '6px',
      2.5: '10px',
      3.5: '14px',
      7: '28px',
      9: '36px',
      11: '44px',
      12: '48px',
      24: '96px',
      32: '128px',
      36: '144px',
      40: '160px',
      48: '192px',
      64: '256px',
      72: '288px',
      80: '320px',
    },

    // ── TYPE ───────────────────────────────────────────────────────────────
    fontSize: {
      'mono-xs': ['9px', { lineHeight: '1.35' }],
      'mono-sm': ['9.5px', { lineHeight: '1.4' }],
      mono: ['10px', { lineHeight: '1.4' }],
      'mono-lg': ['10.5px', { lineHeight: '1.45' }],
      xs: ['11px', { lineHeight: '1.45' }],
      sm: ['11.5px', { lineHeight: '1.45' }],
      body: ['12.5px', { lineHeight: '1.55' }],
      card: ['13.5px', { lineHeight: '1.35', letterSpacing: '-0.01em' }],
      sub: ['15px', { lineHeight: '1.3', letterSpacing: '-0.01em' }],
      lead: ['17px', { lineHeight: '1.5', letterSpacing: '-0.01em' }],
      stat: ['19px', { lineHeight: '1.15', letterSpacing: '-0.02em' }],
      tile: ['22px', { lineHeight: '1.1', letterSpacing: '-0.025em' }],
      page: ['24px', { lineHeight: '1.2', letterSpacing: '-0.022em' }],
      hero: ['26px', { lineHeight: '1.25', letterSpacing: '-0.024em' }],
      kpi: ['36px', { lineHeight: '1', letterSpacing: '-0.035em' }],
      display: ['44px', { lineHeight: '1', letterSpacing: '-0.04em' }],

      /* the public site only — two fluid steps plus the hero headline */
      'site-lede': ['clamp(15px, 1.55vw, 20px)', { lineHeight: '1.55', letterSpacing: '-0.01em' }],
      'site-title': ['clamp(23px, 3.1vw, 42px)', { lineHeight: '1.16', letterSpacing: '-0.03em' }],
      'site-hero': ['clamp(32px, 5.4vw, 78px)', { lineHeight: '1.04', letterSpacing: '-0.035em' }],

      /* ── LEGACY BRIDGE · fontSize ─────────────────────────────────────────
         Kills all 11 Group C casualties (125 occurrences). Mapped to the nearest
         canonical step, so each one lands on a real value in the new ladder
         rather than keeping an old one alive.

         ⚠️ `xs` and `sm` exist in BOTH scales and the canonical values win:
         12→11px and 14→11.5px. Nothing breaks, but `text-sm` is widely used and
         this is the largest purely *visual* shift in the migration. Judge it on
         screen. If it reads too tight, sweep the legacy files
         `text-sm → text-card` and `text-xs → text-sm` — do not change these
         two keys, or new code inherits the old ladder. */
      '2xs': ['10px', { lineHeight: '1.3' }],                                  // was 10px — exact
      base: ['15px', { lineHeight: '1.5', letterSpacing: '-0.01em' }],         // was 16px → `sub`
      lg: ['19px', { lineHeight: '1.15', letterSpacing: '-0.02em' }],          // was 20px → `stat`
      xl: ['24px', { lineHeight: '1.2', letterSpacing: '-0.022em' }],          // was 24px — exact
      '2xl': ['26px', { lineHeight: '1.25', letterSpacing: '-0.024em' }],      // was 30px → `hero`
      '3xl': ['36px', { lineHeight: '1', letterSpacing: '-0.035em' }],         // was 36px — exact
      '4xl': ['44px', { lineHeight: '1', letterSpacing: '-0.04em' }],          // was 48px → `display`
      '5xl': ['44px', { lineHeight: '1', letterSpacing: '-0.04em' }],          // was 56px → `display`
      '6xl': ['44px', { lineHeight: '1', letterSpacing: '-0.04em' }],          // was 64px → `display`
    },

    letterSpacing: {
      tight: '-0.022em',
      normal: '0',
      wide: '0.04em',
      wider: '0.06em',
      caps: '0.1em',
      widest: '0.14em',
      ultra: '0.18em',
      /* no legacy block — the survey found ZERO `tracking-*` uses in app/src */
    },

    borderRadius: {
      none: '0',
      xs: '4px',
      sm: '6px',
      md: '8px',
      in: '10px',
      lg: '12px',
      xl: '14px',
      card: '16px',
      shell: '18px',
      canvas: '22px',
      full: '999px',

      /* ── LEGACY BRIDGE · borderRadius ─────────────────────────────────────
         `pill` (37×) and `button` (17×) were this project's own custom keys —
         they die not against a Tailwind default but because the canonical scale
         names them `full` and `lg`. `DEFAULT` is needed for bare `rounded`.

         Note `card` is in BOTH scales: the canonical 16px wins over the old
         20px, and that is intended — it is the new card radius. */
      DEFAULT: '12px',   // was 12px — exact
      pill: '999px',     // → `full`
      button: '12px',    // → `lg`
      form: '22px',      // was 24px → `canvas`
      '2xl': '22px',     // was 24px → `canvas`
      '3xl': '22px',     // was 24px → `canvas`
    },

    // ── COLOUR ─────────────────────────────────────────────────────────────
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      white: '#FFFFFF',
      black: '#000000',

      paper: '#FBFAF7',
      canvas: '#F4F2ED',

      ink: {
        DEFAULT: '#18171A',
        900: '#18171A',
        850: '#201F24',
        800: '#2A282F',
        700: '#4C4A52',
        600: '#5E5C65',
        500: '#716F78',
        400: '#918F98',
        300: '#B8B6BE',
        200: '#DCDAD5',
        150: '#E7E5E0',
        100: '#F0EEE9',
        50: '#F7F6F2',
      },

      brand: {
        50: '#FEF4EF',
        100: '#FBE3D8',
        200: '#F6C4AF',
        300: '#EFA184',
        400: '#E67E56',
        500: '#D9542B', // marks + fills (3.83:1 on paper — not text)
        600: '#B8421F', // text + links (5.25:1)
        700: '#93331A',
        800: '#6F2714',
        lift: '#FF8A5C', // on ink surfaces (7.64:1)

        /* ── LEGACY BRIDGE · brand ─────────────────────────────────────────
           The old system ran an accent PAIR — info blue #0075ff and primary
           violet #4318ff. The new system has ONE hue. So every old accent
           collapses onto persimmon, and `violet`/`sky` land on the categorical
           series rather than reintroducing a second brand colour.

           `DEFAULT` is load-bearing: without it, bare `bg-brand` / `text-brand`
           / `border-brand` stay dead even though the *name* looks present. It
           points at `600`, not `500`, because bare `text-brand` is used for text
           and `500` is 3.83:1 on paper. */
        DEFAULT: '#B8421F', // was #0075ff → brand-600, text-safe at 5.25:1
        soft: '#FEF4EF',    // was #0a1e48 → brand-50
        focus: '#D9542B',   // was #3993fe → brand-500
        dark: '#B8421F',    // was #21d4fd cyan → brand-600
        violet: '#7A4B8F',  // was #4318ff → series-5
        sky: '#2C6EA8',     // was #9f7aea → series-2
      },

      success: {
        ink: '#0F7B52',
        lift: '#3ECF8E',
        wash: '#E8F6EF',
        line: '#BEE5D3',
        /* LEGACY: bare `text-success` (24×) and `bg-success-fill` (9×) */
        DEFAULT: '#0F7B52',
        fill: '#3ECF8E',
      },
      warning: {
        ink: '#8A5A05',
        lift: '#E5A83B',
        wash: '#FBF2DF',
        line: '#EBD6A5',
        /* LEGACY: `text-warning` (13×), `bg-warning-fill` (8×) */
        DEFAULT: '#8A5A05',
        fill: '#E5A83B',
      },
      critical: { ink: '#C0281C', lift: '#FF6B5A', wash: '#FBE9E7', line: '#F1C4BE' },
      info: { ink: '#1F5FA8', lift: '#6BA6E8', wash: '#E9F1FB', line: '#C3D8F1' },

      /* LEGACY: the old palette called it `danger`, the canonical one calls it
         `critical`. Both names now resolve to the same values. `text-danger`
         (21×) and `bg-danger-fill` are the form-failure colour on every form in
         the app — if this alias is missing, success and failure messages render
         identically. That is a correctness bug wearing a styling bug's clothes. */
      danger: {
        DEFAULT: '#C0281C',
        fill: '#FF6B5A',
        ink: '#C0281C',
        lift: '#FF6B5A',
        wash: '#FBE9E7',
        line: '#F1C4BE',
      },

      /* categorical — platform identity only, fixed order, never cycled */
      series: {
        1: '#D9542B',
        2: '#2C6EA8',
        3: '#B0810E',
        4: '#0E7C5A',
        5: '#7A4B8F',
        d1: '#E06134',
        d2: '#4A8AC9',
        d3: '#B0820A',
        d4: '#2FA37A',
        d5: '#B47ACB',
      },

      /* ── LEGACY BRIDGE · the old semantic surface names ───────────────────
         The polarity flips: the old system was a navy "space" canvas with white
         text; the new one is warm paper with ink text. Every value below is a
         NEW value, so nothing of the old look survives.

         ⚠️ THREE NAMES ARE DELIBERATELY ABSENT — `ink`, `card`, `tile`.

         `ink`  — the old `--ink` means *hairline* (#56577a). The canonical `ink`
                  means *text* (#18171A), and it has a DEFAULT, so `border-ink`
                  would render a near-black hairline instead of a subtle one.
                  It does not go blank; it goes WRONG. Swept by hand in Phase 3b.

         `card` — `colors.card` and `fontSize.card` both generate `.text-card`.
                  Tailwind emits `textColor` after `fontSize`, so the colour would
                  win and every canonical `text-card` (13.5px) would silently lose
                  its size. Sweep the 2 legacy uses instead:
                     bg-card  → bg-white
                     ring-card → ring-white
                  ~7 occurrences, one correct answer each.

         `tile` — same collision with `fontSize.tile` (22px). Sweep:
                     bg-tile → bg-ink-50
                  6 occurrences.

         `card2` does NOT collide and is bridged normally — which matters,
         because it and its opacity variants are ~43 occurrences. */
      bg: '#FBFAF7',            // was #030c1d navy void → paper
      surface: '#FFFFFF',       // was #0f1535 bars/fields → white
      card2: '#F4F2ED',         // was #1a1f37 inner tiles → canvas
      border: '#E7E5E0',        // was #56577a hairline → ink-150
      divider: '#F0EEE9',       // was #e2e8f0 @0.3 → ink-100
      fg: '#18171A',            // was #ffffff text → ink-900
      muted: {
        DEFAULT: '#716F78',     // was #a0aec0 → ink-500 (4.62:1, the smallest text ink)
        strong: '#5E5C65',      // was #cbd5e0 → ink-600 (7.0:1)
      },
      /* ⛔ `pop` IS NOT A COLOUR. Do not re-add it. Do not "bridge" it.
         ────────────────────────────────────────────────────────────────────
         THE ORANGE GLOW. Three rounds of hunting for a persimmon value found
         nothing, because there was nothing to find in any call site — the
         colour was being MANUFACTURED by the config itself.

         `pop` existed here as a colour (#D9542B) AND in `boxShadow` as an
         elevation. Tailwind generates a utility from each, both named
         `.shadow-pop`, and the `boxShadowColor` plugin runs AFTER `boxShadow`
         — so the later rule appends:

             --tw-shadow-color: #d9542b;
             --tw-shadow: var(--tw-shadow-colored);

         …which swaps the neutral shadow for a PERSIMMON one. Every floating
         surface in the product was casting an orange bloom: the account menu,
         the org switcher, the topbar menu, the command palette, `Modal`,
         `Drawer`, the toast, the chart tooltip, and `.sheet` (which @applies
         `shadow-pop`). Making the shadow VALUE neutral could never fix it,
         because the value was being discarded.

         This is the exact trap already documented above for `card`, `tile` and
         `ink` — two scales, one utility name, later plugin wins — and it is the
         fourth member of that family. Deleting the colour is safe and was
         verified, not assumed: `bg-pop`/`text-pop`/`border-pop` have ZERO call
         sites, while `shadow-pop` has eight and every one of them wants the
         elevation. `.btn-pop` is a component class and uses `bg-brand-500`.

         RULE: a key may live in `colors` or in `boxShadow`/`fontSize`, never in
         both. Check before adding one. */
    },

    extend: {
      fontFamily: {
        /**
         * IBM Plex Sans Arabic, everywhere, both scripts. ONE face.
         *
         * Plus Jakarta Sans is dropped: it carries no Arabic glyphs, so in an
         * Arabic-only UI it renders nothing visible — IBM Plex Sans Arabic was
         * already doing all the work through the fallback.
         *
         * `mono` is an alias rather than a deletion: ~100 call sites wear
         * `font-mono` or `text-mono*`, and those classes carry size, tracking and
         * tabular alignment as well as family. Deleting the key would silently
         * hand all of them back to the browser default.
         *
         * `display` is a LEGACY alias for the same reason — the old system had a
         * separate display face; this one does not.
         */
        sans: ['var(--font-ar)', 'system-ui', 'sans-serif'],
        mono: ['var(--font-ar)', 'system-ui', 'sans-serif'],
        display: ['var(--font-ar)', 'system-ui', 'sans-serif'], // LEGACY
      },
      maxWidth: {
        shell: '1440px',
        prose: '68ch',
        /* extend, not replace — so every `max-w-{sm…7xl}` in the legacy files
           survives untouched, including `max-w-7xl` on the dashboard wrapper */
      },
      gridTemplateColumns: {
        12: 'repeat(12, minmax(0, 1fr))',
      },
      backdropBlur: {
        card: '10px',
        glass: '14px',
      },
      boxShadow: {
        /* ⚠️ TIGHT ON PURPOSE — read this before making any of them bigger.
           These were long and soft (`pop` was `0 24px 60px -22px` at 30%), and on
           a WARM canvas a large diffuse neutral shadow does not read as neutral:
           #fbfaf7 tinted by 30% ink over 60px of blur is a peach haze. That is
           the "irregular orange light, and it's big" the owner kept reporting on
           screen after screen — a menu, a plate, a dialog — with no orange
           anywhere in the code to find.
           Short throw, low alpha, and a hairline doing the separating: elevation
           reads as an EDGE, not as a bloom. */
        hair: '0 0 0 1px rgba(24,23,26,0.055)',
        card: '0 1px 2px rgba(24,23,26,0.05), 0 4px 12px -6px rgba(24,23,26,0.10)',
        lift: '0 1px 3px rgba(24,23,26,0.06), 0 8px 20px -10px rgba(24,23,26,0.14)',
        pop: '0 2px 6px rgba(24,23,26,0.07), 0 14px 30px -16px rgba(24,23,26,0.20)',
        inset: 'inset 0 1px 0 rgba(255,255,255,0.6)',
        'glass-inset': 'inset 0 1px 0 rgba(255,255,255,0.14)',

        /* ── LEGACY BRIDGE · boxShadow ────────────────────────────────────
           `shadow-product` (5×) was a custom key in the old config. Everything
           else the legacy files use (`shadow-sm`, `shadow-lg`, `shadow-inner`)
           survives because this block EXTENDS rather than replaces.

           ⛔ `glow` IS GONE — do not bring the key back under any value.
           It was `0 0 20px rgba(217,84,43,0.28)`, a persimmon halo on 26 call
           sites; neutralising the VALUE was the first fix and it was not enough,
           because a key called `glow` invites the next person to make it glow
           again. The two remaining call sites now say `shadow-lift`, which is
           what they always meant. A surface rises; it does not light up.

           If a future design genuinely wants a bloom, it enters the token block
           as a named material with a documented reason — not as this word. */
        product: '0 12px 24px -10px rgba(24,23,26,0.16)',
      },
      backgroundImage: {
        /* ── LEGACY BRIDGE · gradients ────────────────────────────────────
           The KEYS are kept because `bg-gradient-info` alone is 45 occurrences.
           The VALUES are new. `brand` and `info` both resolve to persimmon —
           they are near-identical on purpose, because the old blue+violet pair
           does not exist in a one-hue system. If two adjacent elements now read
           the same, that is the system telling you they were only ever
           distinguished by a colour it no longer has. */
        'gradient-brand': 'linear-gradient(97.89deg, #D9542B 0%, #FF8A5C 100%)',
        'gradient-info': 'linear-gradient(97.89deg, #B8421F 0%, #D9542B 100%)',
        'gradient-card': 'linear-gradient(126.97deg, #FFFFFF 28.26%, #FBFAF7 91.2%)',
        'gradient-menu': 'linear-gradient(126.97deg, #FFFFFF 28.26%, #F7F6F2 91.2%)',
        'gradient-cover': 'linear-gradient(159.02deg, #FBFAF7 14.25%, #F7F6F2 56.45%, #F0EEE9 86.14%)',
      },
      transitionTimingFunction: {
        brand: 'cubic-bezier(.2,.8,.25,1)',
      },
      transitionDuration: {
        150: '150ms',
        240: '240ms',
        300: '300ms',
        420: '420ms',
        620: '620ms',
      },
      keyframes: {
        rise: {
          from: { opacity: '0', transform: 'translateY(12px)' },
          to: { opacity: '1', transform: 'none' },
        },
        'pulse-ring': {
          '0%': { transform: 'scale(0.72)', opacity: '0.85' },
          '100%': { transform: 'scale(1.85)', opacity: '0' },
        },
        shimmer: { '100%': { transform: 'translateX(100%)' } },
        'fade-in': { from: { opacity: '0' }, to: { opacity: '1' } },

      },
      animation: {
        rise: 'rise 420ms cubic-bezier(.2,.8,.25,1) both',
        'pulse-ring': 'pulse-ring 2s cubic-bezier(.2,.8,.25,1) infinite',
        shimmer: 'shimmer 1.6s cubic-bezier(.2,.8,.25,1) infinite',
        'fade-in': 'fade-in 240ms cubic-bezier(.2,.8,.25,1) both',
        /* The hero deck's float and fan live in globals.css next to the rest of
           the `.clip-deck` rules — the fan needs a `:hover`/`:focus-within`
           descendant selector, which a Tailwind utility cannot express. Keeping
           half of one behaviour here and half there is how they drift. */
      },
    },
  },
  plugins: [],
};

export default config;
