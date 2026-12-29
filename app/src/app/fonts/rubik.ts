import localFont from 'next/font/local'

/**
 * ONE face for the entire product: Rubik, both scripts (ADR-147, the owner's
 * choice on 2026-12-04 of a soft face for English and Arabic alike; IBM Plex
 * Sans Arabic before it). Its rounded corners are the softness; its Arabic and
 * its Latin were drawn as one family, so a line that mixes them keeps one
 * colour and one height.
 *
 * The two files are Google's own cuts of Rubik v31, kept here with their
 * licence so that no build asks anybody for them (ADR-246, `W-372`). Each is a
 * variable font that holds every weight of the type ladder: 400, 500, 600 for
 * headings and 700 for figures.
 *
 * Each file answers for its own letters (`unicode-range`, as Google writes it).
 * `globals.css` joins the two under `--font-ar`, with one stand-in after them
 * for the moment before they arrive: the one next/font would make measures the
 * lightest weight of a variable file, and no word here is set in it.
 *
 * next/font serves both under /_next/static/media/, which the CSP permits
 * (`font-src 'self'`). Its options are read while the site is built, so every
 * one of them is written out.
 */
const rubikArabic = localFont({
  src: './rubik-arabic.woff2',
  weight: '300 900',
  display: 'swap',
  variable: '--font-rubik-arabic',
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0600-06FF, U+0750-077F, U+0870-0891, U+0897-08E1, U+08E3-08FF, U+200C-200E, U+2010-2011, U+204F, U+2E41, U+FB50-FDFF, U+FE70-FE74, U+FE76-FEFC, U+102E0-102FB, U+10E60-10E7E, U+10EC2-10EC7, U+10EC9-10EEE, U+10EF0-10EFF, U+1EE00-1EE03, U+1EE05-1EE1F, U+1EE21-1EE22, U+1EE24, U+1EE27, U+1EE29-1EE32, U+1EE34-1EE37, U+1EE39, U+1EE3B, U+1EE42, U+1EE47, U+1EE49, U+1EE4B, U+1EE4D-1EE4F, U+1EE51-1EE52, U+1EE54, U+1EE57, U+1EE59, U+1EE5B, U+1EE5D, U+1EE5F, U+1EE61-1EE62, U+1EE64, U+1EE67-1EE6A, U+1EE6C-1EE72, U+1EE74-1EE77, U+1EE79-1EE7C, U+1EE7E, U+1EE80-1EE89, U+1EE8B-1EE9B, U+1EEA1-1EEA3, U+1EEA5-1EEA9, U+1EEAB-1EEBB, U+1EEF0-1EEF1',
    },
  ],
})

const rubikLatin = localFont({
  src: './rubik-latin.woff2',
  weight: '300 900',
  display: 'swap',
  variable: '--font-rubik-latin',
  adjustFontFallback: false,
  declarations: [
    {
      prop: 'unicode-range',
      value:
        'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD',
    },
  ],
})

/** The class that names both families to every page, on the root element. */
export const RUBIK_CLASS = `${rubikArabic.variable} ${rubikLatin.variable}`
