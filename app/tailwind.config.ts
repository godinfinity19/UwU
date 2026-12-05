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
      /* Liquid Glass v2 (ADR-062): one step up across the ladder — glass carries
         less contrast than paper, and 12.5px body on a translucent pane was the
         first thing every screenshot complained about. */
      xs: ['11.5px', { lineHeight: '1.45' }],
      sm: ['12.5px', { lineHeight: '1.45' }],
      body: ['13.5px', { lineHeight: '1.55' }],
      card: ['14.5px', { lineHeight: '1.35', letterSpacing: '-0.01em' }],
      sub: ['15.5px', { lineHeight: '1.35', letterSpacing: '-0.01em' }],
      lead: ['16.5px', { lineHeight: '1.5', letterSpacing: '-0.012em' }],
      stat: ['18px', { lineHeight: '1.18', letterSpacing: '-0.02em' }],
      tile: ['20px', { lineHeight: '1.15', letterSpacing: '-0.022em' }],
      page: ['24px', { lineHeight: '1.16', letterSpacing: '-0.024em' }],
      hero: ['26px', { lineHeight: '1.18', letterSpacing: '-0.026em' }],
      kpi: ['32px', { lineHeight: '1.05', letterSpacing: '-0.032em' }],
      display: ['38px', { lineHeight: '1.04', letterSpacing: '-0.035em' }],

      /* the public site only — fluid steps, the hero's lede and its display line (ADR-084:
         display at least 2.5x the body, short and wide, never past three lines) */
      'site-lede': ['clamp(14px, 1.25vw, 17px)', { lineHeight: '1.55', letterSpacing: '-0.01em' }],
      'site-lede-lg': ['clamp(16px, 1.4vw, 19.5px)', { lineHeight: '1.55', letterSpacing: '-0.012em' }],
      'site-title': ['clamp(22px, 2.6vw, 36px)', { lineHeight: '1.1', letterSpacing: '-0.032em' }],
      'site-hero': ['clamp(30px, 4vw, 54px)', { lineHeight: '1.04', letterSpacing: '-0.036em' }],
      'site-display': ['clamp(34px, 3.8vw, 56px)', { lineHeight: '1.02', letterSpacing: '-0.04em' }],

      /* ── LEGACY BRIDGE · fontSize ─────────────────────────────────────────
         Kills all 11 Group C casualties (125 occurrences). Mapped to the nearest
         canonical step, so each one lands on a real value in the new ladder
         rather than keeping an old one alive. */
      '2xs': ['10px', { lineHeight: '1.3' }],                                  // was 10px — exact
      base: ['14px', { lineHeight: '1.5', letterSpacing: '-0.01em' }],         // was 16px → `sub`
      lg: ['16.5px', { lineHeight: '1.18', letterSpacing: '-0.02em' }],        // was 20px → `stat`
      xl: ['20px', { lineHeight: '1.2', letterSpacing: '-0.022em' }],          // was 24px — exact
      '2xl': ['22px', { lineHeight: '1.22', letterSpacing: '-0.024em' }],      // was 30px → `hero`
      '3xl': ['28px', { lineHeight: '1.05', letterSpacing: '-0.032em' }],       // was 36px — exact
      '4xl': ['32px', { lineHeight: '1.06', letterSpacing: '-0.035em' }],      // was 48px → `display`
      '5xl': ['34px', { lineHeight: '1.06', letterSpacing: '-0.035em' }],      // was 56px → `display`
      '6xl': ['36px', { lineHeight: '1.06', letterSpacing: '-0.035em' }],      // was 64px → `display`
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

    /* The stamp's corners (ADR-122): every step has its kind, said once in
       `globals.css` ("the stamp"), and nothing else is a corner. `src/test/stamp.test.ts`
       fails on a class outside these, and a name that is not here emits no CSS
       (`check-dead-classes`). The legacy bridge for radii is gone: its last uses
       (`rounded-pill`, `rounded-canvas`, `rounded-xs`) left on 2026-11-18. */
    borderRadius: {
      none: '0',
      sm: '6px',     // an inline mark in a line of words: a key, a code word
      md: '8px',     // a part that hugs a block's corner (12 less its 4 of padding)
      in: '12px',    // a block on a window or a card: a tile, a field, a row, a note, a picture
      lg: '14px',    // a part that hugs a bar's corner (20 less its 6 of padding)
      xl: '16px',    // an icon's tile of 44 to 48: a third of its side
      card: '20px',  // a window, a card, a bar, a sheet, a menu
      shell: '24px', // a band of a page that holds cards, and the phone's dock
      full: '999px', // a control, a tab, a tag, a badge, a face
    },

    // ── COLOUR ─────────────────────────────────────────────────────────────
    colors: {
      transparent: 'transparent',
      current: 'currentColor',
      white: '#FFFFFF',
      black: '#000000',

      /* cool neutrals (ADR-062): the field is a sky, and warm paper on a sky
         turned muddy at the edges of every pane */
      paper: '#F7F8FC',
      canvas: '#EEF1F8',

      ink: {
        DEFAULT: '#121115',
        900: '#121115',
        850: '#19181D',
        800: '#232128',
        700: '#424049',
        600: '#55535C',
        500: '#6B6972',
        400: '#8D8B95',
        300: '#B5B3BC',
        200: '#D9DBE3',
        150: '#E4E6EE',
        100: '#ECEEF4',
        50: '#F4F5F9',
      },

      /* the logo's own colours (ADR-093): its cream heart, peach, pink edge and the
         3D render's salmon as the light steps; the steps that carry words are its pink
         deepened and dusted, each at the luminance the accent always had, so every
         measured contrast holds. The same values are `--brand-*` in globals.css. */
      brand: {
        50: '#FEF4EC',
        100: '#FDEED2', // the logo's cream heart
        200: '#FCDAC0', // the logo's peach
        300: '#F7B6AD', // the logo's pink
        400: '#F1A18B', // the 3D logo's salmon
        500: '#E9806F', // marks (dots, bars), never words
        600: '#A2524E', // text + links, white on it 5.4:1
        700: '#823E3B',
        800: '#642E2C',
        lift: '#F7B6AD', // on ink surfaces

        DEFAULT: '#A2524E',
        soft: '#FEF4EC',
        focus: '#A2524E',
        dark: '#A2524E',
        violet: '#7A4B8F',
        sky: '#2C6EA8',
      },

      success: {
        /* #0F7B52 until ADR-083: on clear glass over tinted sky it read 3.7–4.3:1 at
           11.5–13.5px; this is the same hue, a step darker (5.3:1 over that sky) */
        ink: '#08613F',
        lift: '#3ECF8E',
        wash: '#E8F6EF',
        line: '#BEE5D3',
        /* LEGACY: bare `text-success` (24×) and `bg-success-fill` (9×) */
        DEFAULT: '#08613F',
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

      /* a chart's two outcomes, a video made and a video failed (ADR-148): a step brighter than the state inks, so a
         bar reads as a mark beside words that stay ink. Measured with the dataviz validator against white: ΔE 8.5 for
         deutan vision, 28.6 for normal vision, both 3:1 or better. Never words, never a fill behind them. */
      chart: { made: '#178A5B', failed: '#D63E2E' },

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
      bg: '#F7F8FC',            // was #030c1d navy void → paper
      surface: '#FFFFFF',       // was #0f1535 bars/fields → white
      card2: '#F4F5F9',         // was #1a1f37 inner tiles → canvas
      border: '#E4E6EE',        // was #56577a hairline → ink-150
      divider: '#ECEEF4',       // was #e2e8f0 @0.3 → ink-100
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
         * Rubik, everywhere, both scripts. ONE face (ADR-147; `layout.tsx`
         * loads it into `--font-ar`).
         *
         * Plus Jakarta Sans is dropped: it carries no Arabic glyphs, so in an
         * Arabic-only UI it renders nothing visible.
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
        /* a dashboard page's own column (the owner's word of 2026-11-18): the shell takes the whole window, and
           this stops a page's lines on a very wide screen. Under it (a 1920 window less the rail) a page fills */
        content: '1760px',
        prose: '68ch',
        /* extend, not replace — so every `max-w-{sm…7xl}` in the legacy files
           survives untouched, including `max-w-7xl` on the dashboard wrapper */
      },
      gridTemplateColumns: {
        12: 'repeat(12, minmax(0, 1fr))',
      },
      backdropBlur: {
        /* the three glass weights — see `--blur-*` in globals.css */
        card: '22px',
        glass: '22px',
        chrome: '32px',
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
        hair: '0 0 0 1px rgba(18,17,21,0.06)',
        /* Glass (ADR-060) throws a little longer than paper did — a pane has
           thickness and the shadow is how you see it — but the alpha stays
           under 12% and the throw under 32px, which is where the peach haze
           above began. The inset line is the specular edge of the pane. */
        card: '0 1px 2px rgba(18,17,21,0.04), 0 10px 28px -10px rgba(18,17,21,0.14), inset 0 1px 0 rgba(255,255,255,0.9)',
        lift: '0 2px 4px rgba(18,17,21,0.05), 0 18px 36px -14px rgba(18,17,21,0.18), inset 0 1px 0 rgba(255,255,255,0.92)',
        pop: '0 4px 10px rgba(18,17,21,0.06), 0 26px 52px -18px rgba(18,17,21,0.26), inset 0 1px 0 rgba(255,255,255,0.9)',
        inset: 'inset 0 1px 0 rgba(255,255,255,0.7)',
        'glass-inset': 'inset 0 1px 0 rgba(255,255,255,0.16)',

        product: '0 14px 28px -10px rgba(18,17,21,0.18)',
      },
      backgroundImage: {
        'gradient-brand': 'linear-gradient(104deg, #F6ADA9 0%, #FCDAC0 100%)',
        'gradient-info': 'linear-gradient(104deg, #A2524E 0%, #E9806F 100%)',
        'gradient-card': 'linear-gradient(145deg, #FFFFFF 0%, #F7F8FC 100%)',
        'gradient-menu': 'linear-gradient(145deg, #FFFFFF 0%, #F4F5F9 100%)',
        'gradient-cover': 'linear-gradient(159deg, #F7F8FC 14%, #F4F5F9 56%, #ECEEF4 88%)',
      },
      transitionTimingFunction: {
        /* Apple's standard curve; `--ease` in globals.css and `EASE` in
           lib/motion.ts are the same four numbers (ADR-060). */
        brand: 'cubic-bezier(.32,.72,0,1)',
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
        rise: 'rise 420ms cubic-bezier(.32,.72,0,1) both',
        'pulse-ring': 'pulse-ring 2s cubic-bezier(.32,.72,0,1) infinite',
        shimmer: 'shimmer 1.6s cubic-bezier(.32,.72,0,1) infinite',
        'fade-in': 'fade-in 240ms cubic-bezier(.32,.72,0,1) both',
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
