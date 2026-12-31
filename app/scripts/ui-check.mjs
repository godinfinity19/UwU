#!/usr/bin/env node
/**
 * ui-check — what a type check, a lint and a build cannot see, looked at in a
 * real browser over the running app.
 *
 * All three stay green while a dialog leaves focus behind its backdrop
 * (`CL-71`), while a portalled header adds a second banner landmark (`CL-68`),
 * or while a sentence pushes a phone page wider than the phone. So:
 *
 *   pages    every design-preview page (active, empty, and as a viewer), the clips page
 *            in each state of its one field and last screen, the landing, every
 *            public page, the sign-in pages and the 404 — in English and
 *            Arabic, at 1440, 1024, 768 and 390 px: axe-core finds nothing,
 *            nothing is wider than the viewport, no two controls cover each
 *            other, every row of logos draws them at one size, every id in
 *            the page is the one React holds for it (`ui-check-ids.mjs`,
 *            W-148), nothing is logged as an error.
 *   dialogs  every dialog the preview can open, in both languages: focus is
 *            inside it once it shows, axe finds nothing with it open, Tab
 *            and Shift+Tab never leave it past either of its ends, and
 *            Escape closes it and hands focus back to what opened it; and the
 *            tour a first visit opens has the steps of the one asked for.
 *   menus    the account and organization menus by keyboard: Enter puts focus
 *            on the first item, ArrowUp wraps to the last, Escape gives focus
 *            back to the button.
 *   sheets   the phone sheets (the site's links, the dashboard's menu) at 390 px:
 *            Enter puts focus inside, axe finds nothing open, Escape gives focus
 *            back to the button.
 *   waits    a customer's engine that says nothing holds nothing else: a press is
 *            answered and another page comes, behind a read and behind a form.
 *   forms    every form a person types into, refused by the server, still holds
 *            what was typed.
 *   oldtab   a sign-in page left open over a release opens itself again, once,
 *            says so and works; one that keeps failing ends on its own screen.
 *   contrast every page again at the first and last width, in both languages: each
 *            text run's colour against the real pixels behind the middle of its
 *            line box, where the glyphs stand — glass included, where axe can only
 *            say "incomplete" — reaches 4.5:1 (3:1 for large text).
 *   motion   the landing with motion allowed, at the first width: what a
 *            visitor without the reduced-motion setting gets (the live hero,
 *            the blocks moving with the scroll) loads with no error and no axe
 *            finding; then the stage (ADR-088), at the first width and at a
 *            wide window (1920 × 950, the owner's): every block, scrolled to the
 *            top of the screen under the bar, shows every object of it that is
 *            in the window (nothing left waiting below the stage, faded out),
 *            and its column is at rest (no transform). Then the workflow
 *            page (ADR-173), in both languages: at every width its sentence
 *            becomes the slogan once, on one line, the header no taller; at the
 *            first width the way picker turns, stops under the pointer, with
 *            focus, on the pause button, in a hidden window and off screen,
 *            and its open list has no finding.
 *   and on every page at rest, and with every dialog, menu and sheet open: no
 *   pane of glass hangs outside the blurred pane that is its backdrop root, and
 *   none sits under something that fades — with every reveal faded halfway,
 *   nothing over a pane has an opacity under 1 or an animation on opacity, and
 *   nothing inside a reveal is left out of its fade (ADR-089).
 *
 * In the pages and contrast groups a page whose look throws (a navigation or a photograph that outlives its time on
 * a busy runner) is opened once more on a page of its own (`ui-check-tries.mjs`, W-195). What threw is printed as
 * "tried again", and a warning on GitHub; a page that throws twice is a finding.
 *
 * It needs the app served with the preview switched on:
 *   UWU_DESIGN_PREVIEW=1 npx next start -p 3100 &
 *   npm run ui:check
 * and built with the two Supabase placeholders `.github/workflows/ui.yml` sets: the pages group stops at once
 * on a build that has none (`buildWithoutSettings`).
 *
 * Environment:
 *   UI_CHECK_URL     where the app answers (default http://localhost:3100)
 *   UI_CHECK_CHROME  a Chrome/Chromium executable; without it the installed
 *                    Google Chrome is used (`channel: 'chrome'`, as on GitHub's runners)
 *   UI_CHECK_ONLY    pages | contrast | motion | wide | dialogs | menus | sheets | waits | forms | oldtab — run these groups only,
 *                    comma-separated
 *   UI_CHECK_LOCALES en | ar — look in these languages only, comma-separated. With UI_CHECK_ONLY it is one share of
 *                    the Deploy's checks (the matrix in `.github/workflows/deploy.yml`):
 *                    `UI_CHECK_ONLY=menus UI_CHECK_LOCALES=en npm run ui:check`
 *   UI_CHECK_PLAN    1 prints each group and language this run would look at, a line each, and looks at none:
 *                    `deploy-workflow.test.mjs` adds the Deploy's shares up from it
 *   UI_CHECK_DIALOG  words a dialog's name holds (any case): only the dialogs group runs, and only on those
 *                    dialogs, so a change to one window is checked in a minute, not the whole list
 *   UI_CHECK_LANES   how many groups run at once (default 1, one after another; 2 on a machine with room to spare)
 *   UI_CHECK_WIDTHS  the page widths, comma-separated (default 1440,1024,768,390);
 *                    dialogs and menus use the first
 *   GITHUB_ACTIONS   set by GitHub's runners: each group's findings are also
 *                    written as a job annotation, the one output the sandbox can read
 *
 * The axe rule set is the one the register's audits use (WCAG 2.0–2.2 A/AA and
 * best practice), and "zero" is the bar — not a WCAG claim.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

import { PREVIEW_PAGE_IDS } from '../src/app/design-preview/[page]/pages.ts';
import { MESSAGES } from '../src/lib/messages.ts';
import { TAKEOUT_FILES } from '../src/app/design-preview/[page]/takeout-files.ts';
import { videoBytes, zipOf } from '../src/test/zip-builder.ts';
import { SITE_PAGES } from '../src/lib/site-paths.ts';

import { brokenIds } from './ui-check-ids.mjs';
import { oldTabFindings } from './ui-check-old-tab.mjs';
import { openContext } from './ui-check-reader.mjs';
import { REST_LOOKS, comesToRest, standing } from './ui-check-rest.mjs';
import { firstLine, measuredOnceMore } from './ui-check-tries.mjs';
import { answered } from './ui-check-waits.mjs';

const APP_DIR = fileURLToPath(new URL('..', import.meta.url));
const BASE = (process.env.UI_CHECK_URL ?? 'http://localhost:3100').replace(/\/+$/, '');
const DIALOG_WORDS = (process.env.UI_CHECK_DIALOG ?? '').trim().toLowerCase();
// a dialog named alone runs the one group that opens dialogs
const ONLY = process.env.UI_CHECK_ONLY ?? (DIALOG_WORDS ? 'dialogs' : '');
const LOCALES = chosenFrom('UI_CHECK_LOCALES', process.env.UI_CHECK_LOCALES, /** @type {const} */ (['en', 'ar']));
/** A desktop, the two tablet breakpoints (`lg` 1024, `md` 768 — where the site's links collided) and a phone; the first is the dialogs' and menus' width. */
const WIDTHS = widthsFrom(process.env.UI_CHECK_WIDTHS) ?? [1440, 1024, 768, 390];
const HEIGHT = 900;
const PAGE_CONCURRENCY = 4;
/**
 * How many groups run at once (`W-84`). A group shares nothing with another but the browser, each in contexts of its
 * own, and prints only when it ends, so lanes never mix anyone's lines. One by default: on the owner's PC two lanes
 * ran the whole gate in 792 s against about 1,370 s, but on GitHub's four-core runner they slowed every group by half
 * or more (pages 992 to 1,482 s, contrast 732 to 1,200 s), saved about eight minutes, and three checks that wait for
 * the page to settle ran out of time (run 47520478351, 2026-12-05). `UI_CHECK_LANES=2` on a machine with room to spare.
 */
const LANES = wholeFrom(process.env.UI_CHECK_LANES) ?? 1;
const NAVIGATION_TIMEOUT_MS = 90_000;
/** How long a hold (`HoldButton`, 1.2 s to fill) is kept down at most for its window to move on: the fill, then the covers drawn before the sending shows. */
const HOLD_TIMEOUT_MS = 8_000;
/**
 * How long the dialog walk looks for a control before its check fails. Playwright's own limit is 30 s, and every check
 * a renamed, ambiguous or hidden control breaks pays it: on 2026-12-05 two such breakages (a name that also matched
 * another control, an opener looked up after its window was hidden) left dozens of checks paying it, the dialogs group
 * ran past the Deploy job's limit, and the job was cancelled before the group could print why (`W-84`).
 */
const ACTION_TIMEOUT_MS = 10_000;
const SETTLE_MS = 400;
const SETTLE_TIMEOUT_MS = 4_000;
/** How long a page may take to hydrate, or its reveals to come to rest, before it is measured as it is. */
const READY_TIMEOUT_MS = 8_000;
/** The entrances after a scroll-through: a group's last one ends about a second after its first begins (75 ms apart, 0.42 s each); a busy page gets three times that. */
const ENTRANCES_MS = 3_000;
const SECOND_LOOK_MS = 1_200;
/** Two controls may touch; past this many pixels in both directions one covers the other. */
const COLLISION_TOLERANCE_PX = 2;
const LOCALE_COOKIE = 'rf_locale_v2';
/** The organization the design preview shows (`design-preview/[page]/page.tsx`). */
const PREVIEW_ORG = 'Acme Trading';
const MENU_ITEM = '[role="menuitem"],[role="menuitemradio"],[role="menuitemcheckbox"]';
/** A path no page answers: the 404 page is checked like any other, and its own 404 status is not an error. */
const NOT_FOUND_PATH = '/ui-check-no-such-page';
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'];
/** WCAG 1.4.3: normal text 4.5:1; large text — 24px, or 18.66px at 700 — 3:1. */
const CONTRAST_NORMAL = 4.5;
const CONTRAST_LARGE = 3;
/** The share of a run's pixels allowed under the bar: its worst 5%, so one stray pixel of a neighbouring icon does not decide. */
const CONTRAST_PERCENTILE = 0.05;
/**
 * What is measured of each line box: its middle, without this share at the top and at the bottom.
 * A line box is the font's whole ascent and descent — about 1.5em for IBM Plex Sans Arabic, where this was measured — and
 * its empty top and bottom reached a count chip's border, rose above a 14px badge's circle, and
 * caught the last row of the dock a line slid under: 120 findings, none of them the words (BUG-15).
 */
const CONTRAST_GLYPH_BAND_INSET = 0.2;
/** How long a viewport rests after a scroll before its words are first read (sticky bars and scroll-linked transforms). */
const CONTRAST_SCROLL_REST_MS = 160;
/**
 * Then the words are read again every step until two readings agree — boxes and
 * opacity — so an entrance, a bar condensing or a title fading in has finished
 * before the photograph; a viewport still moving after the last try is measured
 * as it is.
 */
const CONTRAST_SETTLE_STEP_MS = 100;
const CONTRAST_SETTLE_TRIES = 10;
/**
 * A finding must survive a second look this long after the first: headless
 * Chromium sometimes photographs a blurred pane before its backdrop is drawn
 * (black behind ink words reads 1.1:1), and a frame can catch a dialog still
 * arriving. What fails twice is the page; what fails once was the camera.
 */
const CONTRAST_SECOND_LOOK_MS = 450;
/**
 * The dock is the layer fixed to the window's bottom across at least this share of its width (the phone's
 * navigation). A narrower layer down there is not one, so the lines beside it are still measured.
 */
const DOCK_MIN_WIDTH_SHARE = 0.6;
const NO_TEXT_CLASS = 'ui-check-no-text';
/**
 * Words painted by a background clipped to their letters (`background-clip: text`, the living colour's word, ADR-090)
 * stay visible when their colour goes transparent, so the photograph would hold the words themselves and measure them
 * against their own paint (1.03:1). `textRuns` marks the element that paints them, and the photograph drops its image.
 */
const CLIPPED_TEXT_ATTR = 'data-ui-check-clipped';
/** Words made transparent, and nothing else changed: no layout moves, so the photograph shows exactly what sits behind them. */
const CONTRAST_STYLE = `html{scroll-snap-type:none!important;scroll-behavior:auto!important}html.${NO_TEXT_CLASS} *,html.${NO_TEXT_CLASS} *::before,html.${NO_TEXT_CLASS} *::after{color:transparent!important;-webkit-text-fill-color:transparent!important;text-shadow:none!important;transition:none!important;caret-color:transparent!important}html.${NO_TEXT_CLASS} [${CLIPPED_TEXT_ATTR}]{background-image:none!important}`;

const AXE_SOURCE = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');

/** @param {'en' | 'ar'} locale @param {keyof typeof MESSAGES.en} key */
const label = (locale, key) => MESSAGES[locale][key];

/** `"1024,768"` → `[1024, 768]`; anything else is refused aloud rather than ignored. @param {string | undefined} raw */
function widthsFrom(raw) {
  if (!raw) return null;
  const widths = raw.split(',').map((part) => Number(part.trim()));
  if (widths.length === 0 || widths.some((width) => !Number.isInteger(width) || width < 280 || width > 3840)) {
    throw new Error(`UI_CHECK_WIDTHS must be whole pixel widths between 280 and 3840, comma-separated — got "${raw}"`);
  }
  return widths;
}

/** `"3"` → `3`; anything but a whole number from 1 to 8 is refused aloud, like the widths. @param {string | undefined} raw */
function wholeFrom(raw) {
  if (!raw) return null;
  const lanes = Number(raw.trim());
  if (!Number.isInteger(lanes) || lanes < 1 || lanes > 8) throw new Error(`UI_CHECK_LANES must be a whole number from 1 to 8 — got "${raw}"`);
  return lanes;
}

/**
 * `"menus,sheets"` → those of `known`, in its order, or all of them when nothing is asked. A name that is not one of
 * them is refused aloud: left out in silence, it would be a check that nobody ran.
 *
 * @template {string} T
 * @param {string} setting @param {string | undefined} raw @param {readonly T[]} known
 * @returns {T[]}
 */
function chosenFrom(setting, raw, known) {
  if (!raw) return [...known];
  const asked = raw.split(',').map((part) => part.trim());
  if (asked.some((name) => !known.some((one) => one === name))) throw new Error(`${setting} must be one or more of ${known.join(', ')}, comma-separated — got "${raw}"`);
  return known.filter((name) => asked.includes(name));
}

// ── what to look at ─────────────────────────────────────────────────────────

/** The sign-in pages are the folders under `app/(auth)/`, as the public pages are the ones under `app/(site)/`. */
function authPages() {
  const dir = `${APP_DIR}/src/app/(auth)`;
  return readdirSync(dir)
    .filter((name) => !name.startsWith('_') && statSync(`${dir}/${name}`).isDirectory())
    .map((name) => `/${name}`);
}

/** The clips page's name, kept apart from its address as every preview's is in `pageUrls`: written out in a path with its
 * query, it reads to the code scan as a database query on a table of that name (`.semgrep/rules.yml`, SEC-24). */
const CLIPS_PAGE = 'clips';

/** @param {'en' | 'ar'} locale @returns {string} the clips page's preview, active, as a path */
const clipsPreview = (locale) => `/design-preview/${CLIPS_PAGE}?state=active&locale=${locale}`;

/** @param {'en' | 'ar'} locale */
function pageUrls(locale) {
  const preview = PREVIEW_PAGE_IDS.flatMap((id) => [
    `/design-preview/${id}?state=active&locale=${locale}`,
    `/design-preview/${id}?state=empty&locale=${locale}`,
    // the most restricted role: what a viewer may not use is not offered, and what is offered must pass too
    `/design-preview/${id}?state=active&locale=${locale}&role=viewer`,
  ]);
  // the clips page as a person in one of the automatic way's countries sees it: that way listed first (ADR-173)
  const inside = `${clipsPreview(locale)}&country=DE`;
  // its one field and its last screen, in every state an address opens (ADR-173)
  const states = [
    ...['idle', 'looking', 'found', 'refused', 'reading', 'notyours', 'chosen', 'nochannel', 'sample'].map((field) => `field=${field}`),
    ...['uploading', 'stopped', 'needsfile', 'unreachable', 'processing', 'sample'].map((last) => `last=${last}`),
    // the automatic way, open as for a workspace that tries it: a video picked from the channel, and those on their way
    ...['picked', 'waits'].map((field) => `country=DE&trial=automatic&field=${field}`),
  ].map((query) => `${clipsPreview(locale)}&${query}`);
  return [...preview, inside, ...states, '/', ...SITE_PAGES, ...authPages(), NOT_FOUND_PATH];
}

/**
 * Each dialog: the page it opens on, an optional disclosure to open first, and
 * the control that opens it. Labels come from the message table, so a copy edit
 * does not break the check — a renamed key does, loudly.
 *
 * `returnsTo` names where focus belongs after Escape when that is not the
 * trigger — a dialog opened from a menu item gives focus to the menu's button.
 *
 * `over` says `before` opened a window of its own, which this one takes the place of (ADR-149) and returns to when it closes.
 *
 * `query` is added to the page's address, after its state and language.
 *
 * `tab` is a tab of the page to open before anything else, for a control that lives on one that is not shown
 * first. `inside` is controls pressed in the dialog once it is open and focus is in it, in order, for a part of it
 * that is not shown first (a platform's panel in the publish window); the dialog is measured after them. A control
 * marked `hold` is held down, not clicked (`pressControl`).
 *
 * @typedef {{ name: string, page: string, query?: string, over?: boolean, tab?: () => Locate, before?: (l: 'en' | 'ar') => Locate | Locate[], trigger: (l: 'en' | 'ar') => Locate, files?: () => Promise<Chosen[]>, inside?: (l: 'en' | 'ar') => Locate[], returnsTo?: (l: 'en' | 'ar') => Locate }} DialogCheck
 * @typedef {{ name: string, mimeType: string, buffer: Buffer }} Chosen a file handed to the chooser the trigger opens
 * @typedef {{ role?: 'button' | 'menuitem' | 'switch', name?: string, exact?: boolean, expanded?: boolean, css?: string, hold?: boolean }} Locate
 */

/** @param {'en' | 'ar'} l */
const orgButton = (l) => ({ name: label(l, 'org.current').replace('{name}', PREVIEW_ORG), exact: true });
/** The History tab of a workflow's page (ADR-114): its videos, and the windows they open, live there. */
const historyTab = () => ({ css: '[role="tab"][id$="-history"]' });
/** The tab of History that lists the videos still waiting or being worked on. */
const queueTab = () => ({ css: '[role="tab"][id$="-queue"]' });
/** The control that cancels a run while it waits or works (ADR-248). */
const cancelRun = () => ({ css: 'button[data-opens="cancel-run"]' });
/** The top bar's control of an upload whose window is closed: the one there that shows a figure. */
const uploadChip = () => ({ css: 'header button:has(> span.ltr-num)' });
/** An account's face in the publish window, a tab named `<platform> · <account> · On|Off`, the brand the same in both languages. */
const platformTab = (/** @type {string} */ platform) => ({ css: `[role="dialog"] [role="tab"]:has-text("${platform} ·")` });
/** The switch that turns the shown account on, the first switch of its panel. */
const publishHere = () => ({ css: '[role="dialog"] [role="switch"]' });
/**
 * An option of the list that is open. A closed list keeps its options in the page, unseen but with a size of their
 * own, and two lists of one panel may offer the same name (the language of a title, and a language to add): an
 * option found by its name alone is the first of them, which may sit in a list nobody opened.
 */
const openOption = (/** @type {string} */ name) => ({ css: `[role="dialog"] [role="combobox"][aria-expanded="true"] ~ * [role="option"]:has-text("${name}")` });
/** The round button on a clip's card that plays it, named for the first clip. @param {'en' | 'ar'} l */
const playClip = (l) => ({ name: label(l, 'clips.card.play').replace('{which}', label(l, 'clips.clip.which').replace('{n}', '1')) });
/**
 * A clip card's "Publish", named for its clip and matched whole: a bare "Publish" also names the "Published on …"
 * disclosure above it on the same card (ADR-148), and the walk pressed that one instead.
 * A clip with checks to look at says "Review and publish" instead (`clips.draft.review`).
 * @param {'en' | 'ar'} l
 * @param {number} n
 * @param {string} [key]
 */
const publishClipNumber = (l, n, key = 'clips.publish.open') => ({ name: `${label(l, key)} ${label(l, 'clips.clip.which').replace('{n}', String(n))}`, exact: true });
/** The first clip's "Publish". @param {'en' | 'ar'} l */
const publishClip = (l) => publishClipNumber(l, 1);
/** The publish window's "Next", which moves it one step on. @param {'en' | 'ar'} l */
const nextStep = (l) => ({ name: label(l, 'pub.step.next'), exact: true });
/** One way to choose the clip's cover: a card, named by its title. @param {'en' | 'ar'} l @param {keyof typeof MESSAGES.en} key */
const coverWay = (l, key) => ({ css: `[role="dialog"] label:has-text("${label(l, key)}")` });
/** The publish window's one held control (ADR-124): the press that sends the clip, kept down until it fills. */
const publishAll = () => ({ css: '[role="dialog"] button[data-hold]', hold: true });
/** The fixture's one stories run (StoryX), opened by its own "View stories". @param {'en' | 'ar'} l */
const storiesRun = (l) => ({ name: label(l, 'clips.lib.viewStories') });
/** Its gallery's "Publish the stories", which puts every story on one timeline. @param {'en' | 'ar'} l */
const publishStories = (l) => ({ name: label(l, 'clips.story.publishAll'), exact: true });
/**
 * The story window's faces (ADR-141): its first step, its timeline, the gap picked in days (the window's own list), and
 * the sending of eight stories to two accounts each.
 */
const STORY_FACES = [
  { face: 'its first step', inside: () => [] },
  { face: 'the timeline', inside: (/** @type {'en' | 'ar'} */ l) => [nextStep(l)] },
  { face: 'the gap in days', inside: (/** @type {'en' | 'ar'} */ l) => [nextStep(l), { name: label(l, 'pub.story.gap.inDays'), exact: true }] },
  { face: 'the sending', inside: (/** @type {'en' | 'ar'} */ l) => [nextStep(l), publishAll()] },
];
/** TikTok's account turned on and its post turned into a draft for the creator's inbox (ADR-126). @param {'en' | 'ar'} l */
const tiktokDraft = (l) => [platformTab('TikTok'), publishHere(), { role: /** @type {const} */ ('switch'), name: label(l, 'pub.tiktok.draft'), exact: true }];
/**
 * Each platform's panel in the publish window, which the window does not show first: Instagram's is on in the
 * fixture's choice; the others are turned on so their fields are measured (ADR-117…ADR-121, ADR-136), and TikTok's
 * again as a draft, the panel's other face (ADR-126).
 */
const PANELS = [
  { platform: 'Instagram', inside: () => [platformTab('Instagram')] },
  ...['YouTube', 'TikTok', 'Snapchat', 'X', 'Pinterest', 'Vimeo'].map((platform) => ({ platform, inside: () => [platformTab(platform), publishHere()] })),
  { platform: 'TikTok, as a draft', inside: tiktokDraft },
  // Facebook's folded options unfolded (ADR-117): the window shows Facebook first, and its "Who sees it" is the one
  // group there under a heading of its own, which no face had opened (ISSUES `CL-170`). Clip 1 is already up on the
  // Page in the fixture, and a window ticks no account that holds its clip (`CL-174`), so Facebook is turned on first
  {
    platform: 'Facebook, its advanced options',
    inside: (/** @type {'en' | 'ar'} */ l) => [publishHere(), { name: label(l, 'pub.window.advanced'), expanded: false }],
  },
  // YouTube's folded options unfolded (ADR-153): its category list as YouTube names it, its licence, its two switches
  {
    platform: 'YouTube, its advanced options',
    inside: (/** @type {'en' | 'ar'} */ l) => [platformTab('YouTube'), publishHere(), { name: label(l, 'pub.window.advanced'), expanded: false }],
  },
  // YouTube's languages (ADR-155): one added from the list as YouTube names it (the fixture's is in English in both
  // languages), so its own title and description are measured, and the title's language is seen asked for
  {
    platform: 'YouTube, a language added',
    inside: (/** @type {'en' | 'ar'} */ l) => [
      platformTab('YouTube'),
      publishHere(),
      { name: label(l, 'pub.window.advanced'), expanded: false },
      { css: `[role="dialog"] [role="combobox"]:has-text("${label(l, 'pub.f.languageAdd')}")` },
      openOption('French'),
    ],
  },
];
/**
 * The publish window's other faces (ADR-122), each measured as it stands: its one "Connect" opened, the cover step
 * with a moment chosen and a platform's own cover unfolded, the last step, and the sending that follows the hold
 * (the fixture answers account by account, so the window is caught on its way).
 */
const PUBLISH_FACES = [
  { face: 'its Connect opened', inside: (/** @type {'en' | 'ar'} */ l) => [{ name: label(l, 'pub.window.connect'), exact: true }] },
  // the writer asked for the clip's words (ADR-137): X is turned on first, since the fixture's writer holds X's words
  // back, so the window is measured with a platform it could not write for named under the control
  { face: 'its words asked of the writer', inside: (/** @type {'en' | 'ar'} */ l) => [platformTab('X'), publishHere(), { name: label(l, 'pub.write.button'), exact: true }] },
  { face: 'the cover step', inside: (/** @type {'en' | 'ar'} */ l) => [nextStep(l)] },
  {
    face: 'a moment as the cover, and a platform’s own',
    // Facebook (shown first, off since clip 1 is up on the Page) is turned on, so a platform has a cover of its own to unfold
    inside: (/** @type {'en' | 'ar'} */ l) => [publishHere(), nextStep(l), coverWay(l, 'pub.cover.mode.frame'), { name: label(l, 'pub.cover.custom'), expanded: false }],
  },
  { face: 'a picture as the cover', inside: (/** @type {'en' | 'ar'} */ l) => [nextStep(l), coverWay(l, 'pub.cover.mode.upload')] },
  // the cinematic cover (ADR-151): its panel before anything is asked, then once the fixture's writer has painted it
  { face: 'a cinematic cover, not made yet', inside: (/** @type {'en' | 'ar'} */ l) => [nextStep(l), coverWay(l, 'pub.cover.mode.cinematic')] },
  {
    face: 'a cinematic cover, made',
    inside: (/** @type {'en' | 'ar'} */ l) => [nextStep(l), coverWay(l, 'pub.cover.mode.cinematic'), { name: label(l, 'pub.cover.cine.make'), exact: true }],
  },
  { face: 'the last step', inside: (/** @type {'en' | 'ar'} */ l) => [nextStep(l), nextStep(l)] },
  // a TikTok draft names where its words and cover are chosen, and how the creator finishes it (ADR-126)
  { face: 'the last step, with a TikTok draft', inside: (/** @type {'en' | 'ar'} */ l) => [...tiktokDraft(l), nextStep(l), nextStep(l)] },
  // Facebook turned on first (clip 1 is up on the Page, so it opens off), then held to send
  { face: 'the sending', inside: (/** @type {'en' | 'ar'} */ l) => [publishHere(), nextStep(l), nextStep(l), publishAll()] },
];
const zipFile = (/** @type {string} */ name, /** @type {Buffer} */ buffer) => ({ name, mimeType: 'application/zip', buffer });
/** An archive of the sizes the preview's channel holds (`takeout-files.ts`), packed as Google packs one. */
async function takeoutArchive() {
  const source = zipOf(Object.values(TAKEOUT_FILES).map(({ name, size }) => ({ name: `Takeout/YouTube and YouTube Music/videos/${name}`, bytes: videoBytes(size), deflate: true })));
  return [zipFile('takeout-20261222T101010Z-001.zip', Buffer.from(await source.read(0, source.length)))];
}
/** The field's way picker, turned to Google Takeout; the way's window opens from the files its button is given. */
const takeoutWay = () => [{ css: '[data-tour="lts-field"] [role="combobox"]' }, { css: '[data-tour="lts-field"] [role="option"][data-way="takeout"]' }];
const chooseArchive = (/** @type {'en' | 'ar'} */ l) => ({ name: label(l, 'lts.field.archive'), exact: true });
const archivePicked = (/** @type {string} */ name, /** @type {string} */ query, /** @type {boolean} */ pressed) => ({
  name,
  page: 'clips',
  query: `&trial=takeout${query}`,
  before: takeoutWay,
  trigger: chooseArchive,
  files: takeoutArchive,
  inside: () => (pressed ? [{ css: '[role="dialog"] button.brand-fill' }] : []),
});

/** @type {DialogCheck[]} */
const DIALOGS = [
  archivePicked('a Takeout archive, what was found in it', '', false),
  archivePicked('a Takeout archive, being sent', '', true),
  archivePicked('a Takeout archive, paused', '&pull=paused', true),
  archivePicked('a Takeout archive, over', '&pull=over', true),
  { ...archivePicked('a Takeout archive that is no zip', '', false), files: async () => [zipFile('holiday.zip', Buffer.from('not a zip at all, only some words'))] },
  { name: 'connect an engine', page: 'engines', trigger: (l) => ({ name: label(l, 'action.connectEngine'), exact: true }) },
  { name: 'replace key', page: 'engines', trigger: (l) => ({ name: label(l, 'eng.key.replace'), exact: true }) },
  {
    name: 'workflow steps, from a connection',
    page: 'engines',
    before: (l) => ({ name: label(l, 'wf.engine.show'), expanded: false }),
    trigger: (l) => ({ name: label(l, 'wf.view.open') }),
  },
  {
    name: 'turn a workflow off (confirmation)',
    page: 'engines',
    before: (l) => ({ name: label(l, 'wf.engine.show'), expanded: false }),
    trigger: (l) => ({ name: label(l, 'wf.engine.turnOff') }),
  },
  { name: 'workflow steps, from an install', page: 'workflows', trigger: (l) => ({ name: label(l, 'wf.view.open') }) },
  { name: 'workflow steps, from a run', page: 'runs', trigger: () => ({ css: 'button[data-opens="steps"]' }) },
  { name: 'cancel a run, from Processing', page: 'runs', trigger: cancelRun },
  // the preview's automations are both on while the automatic way is shut, so they read as paused (ADR-173)
  { name: 'the settings of a paused automation', page: 'automation', trigger: () => ({ css: '[data-automation-source]' }) },
  { name: 'the tour of a workflow’s page', page: 'clips', trigger: (l) => ({ name: label(l, 'lts.how.tour') }) },
  // "Customise" stands beside the field's sentence once the field holds a video
  { name: 'customise a video', page: 'clips', query: '&field=found', trigger: (l) => ({ name: label(l, 'lts.customise'), exact: true }) },
  // a video whose run still waits or works: the press starts nothing, and asks whether to start another
  { name: 'a video that already has a run', page: 'clips', query: '&field=already', trigger: (l) => ({ name: label(l, 'lts.manual.go'), exact: true }) },
  // the automatic way (ADR-215): what Google is asked for before its own dialog opens, and ending that permission
  { name: 'let Google hand over the videos', page: 'clips', query: '&trial=automatic&field=picked', trigger: (l) => ({ name: label(l, 'lts.manual.go'), exact: true }) },
  { name: 'stop getting videos from Google', page: 'clips', query: '&trial=automatic&field=waits', trigger: () => ({ css: 'button[data-opens="google-stop"]' }) },
  // a file on its way or stopped, its window closed: the top bar's control opens it, and closing it goes to History
  // (`closeLastScreen`), where the run waits
  ...['uploading', 'stopped'].map((last) => ({
    name: `the last screen, ${last}`,
    page: 'clips',
    query: `&last=${last}`,
    trigger: uploadChip,
    returnsTo: historyTab,
  })),
  { name: 'a video’s details', page: 'clips', tab: historyTab, trigger: (l) => ({ name: label(l, 'clips.lib.view') }) },
  { name: 'a video’s details, a run that stopped', page: 'clips', tab: historyTab, trigger: (l) => ({ name: label(l, 'clips.lib.details') }) },
  { name: 'cancel a run, from the last screen', page: 'clips', query: '&last=uploading', over: true, before: uploadChip, trigger: cancelRun },
  {
    name: 'cancel a run, from its video’s details',
    page: 'clips',
    tab: historyTab,
    over: true,
    before: (l) => [queueTab(), { name: label(l, 'clips.lib.details') }],
    trigger: cancelRun,
  },
  // a clip's player and the publish window open over a video's details, and close alone (`lib/dialog-stack.ts`)
  { name: 'watch a clip', page: 'clips', tab: historyTab, over: true, before: (l) => ({ name: label(l, 'clips.lib.view') }), trigger: playClip },
  { name: 'publish a clip', page: 'clips', tab: historyTab, over: true, before: (l) => ({ name: label(l, 'clips.lib.view') }), trigger: publishClip },
  ...PANELS.map(({ platform, inside }) => ({
    name: `publish a clip, ${platform}’s panel`,
    page: 'clips',
    tab: historyTab,
    over: true,
    before: (/** @type {'en' | 'ar'} */ l) => ({ name: label(l, 'clips.lib.view') }),
    trigger: publishClip,
    inside,
  })),
  ...PUBLISH_FACES.map(({ face, inside }) => ({
    name: `publish a clip, ${face}`,
    page: 'clips',
    tab: historyTab,
    over: true,
    before: (/** @type {'en' | 'ar'} */ l) => ({ name: label(l, 'clips.lib.view') }),
    trigger: publishClip,
    inside,
  })),
  // a clip's "Cover" opens the same window on its cover step
  { name: 'publish a clip, opened on its cover', page: 'clips', tab: historyTab, over: true, before: (l) => ({ name: label(l, 'clips.lib.view') }), trigger: (l) => ({ name: label(l, 'clips.card.cover') }) },
  // a clip of three minutes goes to the Page as a video, not a Reel (PRD-37): Facebook's advanced options with the
  // Reel's own three switches drawn off and saying why, and the last step naming the Page video. The Page does not hold
  // clip 3, so its window opens with Facebook on; clip 3 has two checks to look at, so its card says "Review and publish"
  ...[
    { face: 'Facebook’s advanced options', inside: (/** @type {'en' | 'ar'} */ l) => [{ name: label(l, 'pub.window.advanced'), expanded: false }] },
    { face: 'the last step', inside: (/** @type {'en' | 'ar'} */ l) => [nextStep(l), nextStep(l)] },
  ].map(({ face, inside }) => ({
    name: `publish a clip of three minutes, ${face}`,
    page: 'clips',
    tab: historyTab,
    over: true,
    before: (/** @type {'en' | 'ar'} */ l) => ({ name: label(l, 'clips.lib.view') }),
    trigger: (/** @type {'en' | 'ar'} */ l) => publishClipNumber(l, 3, 'clips.draft.review'),
    inside,
  })),
  // a stories run's gallery, its stories on one timeline, and one story's own window (StoryX, ADR-141)
  { name: 'a stories run’s details', page: 'clips', tab: historyTab, trigger: storiesRun },
  ...STORY_FACES.map(({ face, inside }) => ({
    name: `publish the stories, ${face}`,
    page: 'clips',
    tab: historyTab,
    over: true,
    before: storiesRun,
    trigger: publishStories,
    inside,
  })),
  {
    name: 'publish one story',
    page: 'clips',
    tab: historyTab,
    over: true,
    before: storiesRun,
    trigger: (l) => ({ name: `${label(l, 'clips.publish.open')} ${label(l, 'clips.story.which').replace('{n}', '1')}`, exact: true }),
  },
  { name: 'manage a connected platform', page: 'publishing', trigger: (l) => ({ name: label(l, 'pub.tile.manage') }) },
  { name: 'command palette', page: 'overview', trigger: (l) => ({ name: label(l, 'action.search') }) },
  { name: 'activity panel', page: 'overview', trigger: (l) => ({ name: label(l, 'a11y.activity') }) },
  {
    name: 'new organization, from the organization menu',
    page: 'overview',
    before: orgButton,
    trigger: (l) => ({ role: 'menuitem', name: label(l, 'org.create') }),
    returnsTo: orgButton,
  },
  // choosing another workspace while a file is sent asks before it stops the upload (ADR-211)
  {
    name: 'another workspace, while a file is sent',
    page: 'clips',
    query: '&last=uploading',
    before: orgButton,
    trigger: () => ({ css: '[role="menuitemradio"][aria-checked="false"]' }),
    returnsTo: orgButton,
  },
];

/**
 * Each menu button: how to find it. Both menus are portalled to the end of
 * `<body>`, so axe runs on them open without its `region` rule only
 * (`OPEN_MENU_SKIPS`) — the account menu used to skip axe altogether for that
 * one rule (`W-29`).
 *
 * @typedef {{ name: string, find: (page: import('playwright-core').Page, l: 'en' | 'ar') => import('playwright-core').Locator }} MenuCheck
 */
/** @type {MenuCheck[]} */
const MENUS = [{ name: 'organization menu', find: (page, l) => locate(page, orgButton(l)) }];

/**
 * The account panel is a stack panel since ADR-124, not a menu: a non-modal dialog whose rows push pages. From the
 * keyboard, Enter opens it with focus on its first row; Enter on a row that opens a page puts focus on Back; Escape
 * goes back a page, with focus on the row that opened it; Escape again closes it, with focus on its button.
 */
const ACCOUNT_PANEL = {
  name: 'account panel',
  find: (/** @type {import('playwright-core').Page} */ page, /** @type {'en' | 'ar'} */ l) =>
    page.locator('button[aria-haspopup="dialog"]').filter({ hasText: label(l, 'nav.account') }).first(),
};

/**
 * The sheets a phone opens from its bar: a button that shows links under it (a
 * disclosure, not a menu — no arrows). Opened from the keyboard, focus is on a
 * link inside; with it open axe finds nothing; Escape closes it with focus back
 * on the button.
 */
const SHEETS = [
  { name: 'site links sheet', path: () => '/' },
  { name: 'dashboard menu sheet', path: (/** @type {'en' | 'ar'} */ l) => `/design-preview/overview?state=active&locale=${l}` },
];
/** A phone's width, where both sheets have their button. */
const SHEET_WIDTH = 390;

// ── answers for what a page asks a customer's engine ────────────────────────

/** A connection's workflows and one workflow's steps: what the preview's fixtures cannot answer. */
const ENGINE_LIST = {
  workflows: [{ id: 'Xy12', name: 'Orders → invoices', active: true, updatedAt: '2026-10-23T07:40:00.000Z' }],
  readAt: '2026-10-23T08:15:00.000Z',
};
const ENGINE_WORKFLOW = {
  graph: {
    steps: [
      { id: '0', name: 'Every morning', type: 'Schedule Trigger', starts: true, disabled: false },
      { id: '1', name: 'Low stock?', type: 'If', starts: false, disabled: false },
      { id: '2', name: 'Email the supplier', type: 'Gmail', starts: false, disabled: false },
    ],
    links: [
      { from: '0', to: '1', kind: 'next', way: null, condition: null },
      { from: '1', to: '2', kind: 'next', way: { kind: 'yes' }, condition: null },
    ],
    truncated: false,
  },
  readAt: '2026-10-23T08:15:00.000Z',
};
/** Where a connection's workflows are read; one workflow's steps are one part deeper. */
const ENGINE_LIST_URL = `${BASE}/api/engines/*/workflows`;

/** @param {import('playwright-core').Page} page */
async function answerEngineReads(page) {
  await page.route(ENGINE_LIST_URL, (route) => route.fulfill({ json: { ok: true, value: ENGINE_LIST } }));
  await page.route(`${ENGINE_LIST_URL}/*`, (route) => route.fulfill({ json: { ok: true, value: ENGINE_WORKFLOW } }));
}

// ── browser plumbing ────────────────────────────────────────────────────────

async function launch() {
  const executablePath = process.env.UI_CHECK_CHROME;
  return chromium.launch({
    ...(executablePath ? { executablePath } : { channel: 'chrome' }),
    args: ['--no-sandbox', '--disable-gpu'],
  });
}

/** @param {import('playwright-core').Browser} browser @param {'en' | 'ar'} locale @param {number} width */
async function newContext(browser, locale, width) {
  const context = await openContext(browser, { viewport: { width, height: HEIGHT }, reducedMotion: 'reduce' });
  await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: BASE }]);
  // An init script is injected by the browser itself, so the page's CSP — a nonce per request — does not apply to it.
  await context.addInitScript({ content: AXE_SOURCE });
  return context;
}

/** Errors the page logged or threw while it was open. @param {import('playwright-core').Page} page */
function collectErrors(page) {
  /** @type {string[]} */
  const errors = [];
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text().slice(0, 200));
  });
  page.on('pageerror', (error) => errors.push(`uncaught: ${String(error).slice(0, 200)}`));
  return errors;
}

/** Waits until the page is at rest (`comesToRest`): an entrance half-faded reads as low contrast. One that never is, is measured as it is. @param {import('playwright-core').Page} page */
async function settle(page) {
  await page.evaluate(comesToRest, { looks: REST_LOOKS, limitMs: SETTLE_TIMEOUT_MS });
  await page.waitForTimeout(SETTLE_MS);
}

/**
 * React has hydrated the page and its reveals have mounted. `networkidle` is not that: four pages at a time on
 * two CPUs, a page hydrated about a second and a half after its last request, and until then every reveal is
 * as the server wrote it, faded out and lowered (44 px on the site). React keys a fibre on every element it
 * hydrates, and the reveals' first effect cancels the no-JS net (`window.__rv`, armed in the root layout); a
 * page without reveals, or one the net has already shown, has nothing more to wait for.
 */
function isHydrated() {
  const root = document.querySelector('main') ?? document.body;
  if (!Object.keys(root).some((key) => key.startsWith('__reactFiber$'))) return false;
  if (!document.querySelector('[data-reveal]')) return true;
  return /** @type {any} */ (window).__rv === undefined || document.documentElement.classList.contains('rv-off');
}

/**
 * The reveals that should be showing and are not: still faded, or still out of place. Under reduced motion that
 * is every rendered reveal, since the scroll-through brought each one on screen and nothing leaves; with motion,
 * an object off screen on the site's stage has left by design, so only the ones on screen count. Their entrances
 * are framer's own frames, which `document.getAnimations()` (and so `settle`) never sees. Runs in the page.
 *
 * @param {boolean} asWait true for `waitForFunction`: answers whether there are none
 * @returns {string[] | boolean}
 */
function unsettledReveals(asWait) {
  const everywhere = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const unsettled = Array.from(document.querySelectorAll('[data-reveal]')).filter((el) => {
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return false;
    if (!everywhere && (box.bottom <= 0 || box.top >= window.innerHeight)) return false;
    const style = getComputedStyle(el);
    return style.transform !== 'none' || style.getPropertyValue('--reveal').trim() !== '1';
  });
  if (asWait) return unsettled.length === 0;
  return unsettled.map((el) => `${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 32)}"`);
}

/**
 * Scroll through the page once, so every entrance has its cue, and come back up. Each position is held until
 * the page has painted it twice, since an observer looks only when the page paints: four pages at a time on two
 * CPUs, 40 ms often passed without a frame. Bounded, so a page that paints nothing still moves on.
 *
 * @param {import('playwright-core').Page} page
 */
function scrollThrough(page) {
  return page.evaluate(async () => {
    const painted = () =>
      new Promise((resolve) => {
        const fallback = setTimeout(resolve, 500);
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            clearTimeout(fallback);
            resolve(undefined);
          }),
        );
      });
    for (let y = 0; y < document.body.scrollHeight; y += 600) {
      window.scrollTo(0, y);
      await painted();
      await new Promise((resolve) => setTimeout(resolve, 40));
    }
    window.scrollTo(0, 0);
  });
}

/**
 * Under reduced motion, brings each reveal still faded or out of place to the middle of the window and holds it
 * there until the page has painted. A page busy with its own entrances can still let a position pass unpainted
 * (its timer runs before its frame), and a reveal seen only at that position missed its cue: a link one line tall
 * under a section's head did, about one load in eight. With motion an object off screen has left by design, so
 * there is nothing to cue. Runs in the page.
 */
async function cueUnsettled() {
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const painted = () =>
    new Promise((resolve) => {
      const fallback = setTimeout(resolve, 1000);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          clearTimeout(fallback);
          resolve(undefined);
        }),
      );
    });
  const unsettled = Array.from(document.querySelectorAll('[data-reveal]')).filter((el) => {
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) return false;
    const style = getComputedStyle(el);
    return style.transform !== 'none' || style.getPropertyValue('--reveal').trim() !== '1';
  });
  for (const el of unsettled) {
    el.scrollIntoView({ block: 'center' });
    await painted();
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  window.scrollTo(0, 0);
}

/**
 * Once the page is hydrated, scroll through so every entrance has run, come back up, and wait for the reveals to
 * come to rest, cueing one by one any the scroll-through missed. Measured mid-entrance, the legal centre's last
 * row of cards lay 44 px low, over the line under it (Deploy run 40282281736, `/legal [ar 1024]`): a page that was
 * not ready yet, not a page that was wrong. Answers what still is not showing, which is a finding: an object that
 * does not arrive even in the middle of the window stays invisible to a reader too (ME-47).
 *
 * @param {import('playwright-core').Page} page
 * @returns {Promise<string[]>}
 */
async function revealAll(page) {
  await within(page, isHydrated, undefined, READY_TIMEOUT_MS);
  await scrollThrough(page);
  if (!(await within(page, unsettledReveals, true, ENTRANCES_MS))) {
    await page.evaluate(cueUnsettled);
    await within(page, unsettledReveals, true, READY_TIMEOUT_MS);
  }
  await settle(page);
  const unsettled = /** @type {string[]} */ (await page.evaluate(unsettledReveals, false));
  if (unsettled.length === 0) return [];
  return [`${unsettled.length} reveal(s) still faded or out of place, even held in the middle of the window: ${unsettled.slice(0, 3).join(', ')}`];
}

/**
 * `underDialog` says a dialog is open. Every control under it is behind its scrim, a button as wide as the
 * window; axe reads a control that straddles the window's edge as partly covered by that button, and calls
 * what is left of it too small a target (`target-size`). Nothing under an open dialog can be pressed, so that
 * one rule is judged inside the dialog on top only; every other rule still reads the whole page (ISSUES `W-81`).
 *
 * @param {import('playwright-core').Page} page @returns {Promise<string[]>}
 */
function runAxe(page, skip = /** @type {readonly string[]} */ ([]), underDialog = false) {
  return page.evaluate(async ({ tags, off, covered }) => {
    const axe = /** @type {any} */ (window).axe;
    const rules = Object.fromEntries(off.map((id) => [id, { enabled: false }]));
    const result = await axe.run(document, { runOnly: { type: 'tag', values: tags }, rules, resultTypes: ['violations'] });
    const top = covered ? (Array.from(document.querySelectorAll('[role="dialog"]')).pop() ?? null) : null;
    const judged = (/** @type {any} */ v) => {
      if (v.id !== 'target-size' || !top) return v.nodes;
      return v.nodes.filter((/** @type {any} */ n) => {
        const found = document.querySelector(String(n.target[n.target.length - 1]));
        return found ? top.contains(found) : true;
      });
    };
    return result.violations
      .map((/** @type {any} */ v) => ({ v, nodes: judged(v) }))
      .filter((/** @type {any} */ kept) => kept.nodes.length > 0)
      .map((/** @type {any} */ kept) => `axe ${kept.v.id} (${kept.v.impact}): ${kept.nodes.slice(0, 3).map((/** @type {any} */ n) => n.target.join(' ')).join(' | ')}`);
  }, { tags: AXE_TAGS, off: [...skip], covered: underDialog });
}

/** axe's findings, once two looks in a row have seen them (`standing`). @param {import('playwright-core').Page} page */
function axeFindings(page, skip = /** @type {readonly string[]} */ ([]), underDialog = false) {
  return standing(() => runAxe(page, skip, underDialog), () => page.waitForTimeout(SECOND_LOOK_MS));
}

/**
 * An open menu is portalled to the end of `<body>` — out of the blurred bar
 * that would otherwise be its backdrop root (`CL-80`) — so it sits outside
 * every landmark, which axe's best-practice `region` rule reports. A popup a
 * keyboard reaches by focus and `aria-controls` is not page content left out
 * of a landmark; every other rule still runs on it.
 */
const OPEN_MENU_SKIPS = ['region'];

/** The page is no wider than the window; if it is, name the outermost elements past the edge. @param {import('playwright-core').Page} page */
async function overflow(page) {
  return page.evaluate(() => {
    const width = window.innerWidth;
    if (document.documentElement.scrollWidth <= width) return [];
    const past = Array.from(document.body.querySelectorAll('*')).filter((el) => el.getBoundingClientRect().right > width + 1);
    const outermost = past.filter((el) => !past.includes(/** @type {Element} */ (el.parentElement)));
    return [
      `page is ${document.documentElement.scrollWidth}px wide in a ${width}px window: ` +
        outermost.slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')}`).join(', '),
    ];
  });
}

/**
 * No control's words spill out of it, and no two controls cover each other. A
 * bar with more links than room does not make the page wider — the links
 * shrink and their words run over the next link — so neither axe nor the width
 * check saw the site's links colliding at 768px.
 *
 * Spilling is measured on the control itself (content wider than its box, with
 * nothing clipping it). Covering is measured per line — a link that wraps is
 * one box per line, not the rectangle around both — on the part of each box
 * its scrolling ancestors leave visible, and only between controls in the same
 * layer (the page, or one fixed or sticky bar: a bar floating over the content
 * is meant to). A control lying wholly inside another is layered on purpose (a
 * dialog's backdrop under its buttons, a "show password" button in its field).
 *
 * @param {import('playwright-core').Page} page
 */
async function collisions(page) {
  return page.evaluate((tolerance) => {
    const CONTROLS =
      'a[href],button,input:not([type="hidden"]),select,textarea,[role="button"],[role="link"],[role="tab"],[role="switch"],[role="menuitem"],[tabindex]:not([tabindex="-1"])';
    /** The ancestors that clip this element, as one visible window. */
    const clipOf = (el) => {
      let window_ = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity };
      for (let n = el.parentElement; n && n !== document.documentElement; n = n.parentElement) {
        const style = getComputedStyle(n);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const box = n.getBoundingClientRect();
        window_ = {
          left: Math.max(window_.left, box.left),
          top: Math.max(window_.top, box.top),
          right: Math.min(window_.right, box.right),
          bottom: Math.min(window_.bottom, box.bottom),
        };
      }
      return window_;
    };
    const cut = (r, w) => {
      const box = { left: Math.max(r.left, w.left), top: Math.max(r.top, w.top), right: Math.min(r.right, w.right), bottom: Math.min(r.bottom, w.bottom) };
      return box.right - box.left >= 1 && box.bottom - box.top >= 1 ? box : null;
    };
    const layerOf = (el) => {
      for (let n = el.parentElement; n; n = n.parentElement) {
        const { position } = getComputedStyle(n);
        if (position === 'fixed' || position === 'sticky') return n;
      }
      return document.documentElement;
    };
    const name = (el) => {
      const words = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 24);
      return `${el.tagName.toLowerCase()} "${words}"`;
    };
    const within = (inner, outer) =>
      inner.left >= outer.left - 1 && inner.right <= outer.right + 1 && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;

    const controls = Array.from(document.querySelectorAll(CONTROLS))
      .filter((el) => !el.closest('[aria-hidden="true"],[inert]') && getComputedStyle(el).visibility !== 'hidden')
      .map((el) => {
        const clip = clipOf(el);
        const parts = Array.from(el.getClientRects()).map((r) => cut(r, clip)).filter((r) => r !== null);
        return { el, parts, box: el.getBoundingClientRect(), layer: layerOf(el) };
      })
      .filter((c) => c.parts.length > 0);

    const found = [];
    // a field scrolls its own value; not `FIELDS`, which the code graph tied to the session log's lint
    const FIELD_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT']);
    for (const { el } of controls) {
      const style = getComputedStyle(el);
      const spill = el.scrollWidth - el.clientWidth;
      if (!FIELD_TAGS.has(el.tagName) && style.display !== 'inline' && style.overflowX === 'visible' && el.clientWidth > 0 && spill > tolerance) {
        found.push(`the words of ${name(el)} spill ${spill}px out of it`);
      }
    }
    for (const [i, a] of controls.entries()) {
      for (const b of controls.slice(i + 1)) {
        if (a.layer !== b.layer || a.el.contains(b.el) || b.el.contains(a.el)) continue;
        if (within(a.box, b.box) || within(b.box, a.box)) continue;
        const hit = a.parts.some((p) =>
          b.parts.some((q) => {
            const across = Math.min(p.right, q.right) - Math.max(p.left, q.left);
            const down = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
            return across > tolerance && down > tolerance;
          }),
        );
        if (hit) found.push(`${name(a.el)} overlaps ${name(b.el)}`);
      }
    }
    return found.slice(0, 5);
  }, COLLISION_TOLERANCE_PX);
}

/**
 * No pane of glass hangs outside the pane that blurs for it. An element with
 * `backdrop-filter` is the backdrop root of everything inside it, so a blurred
 * panel nested in a blurred bar blurs only the bar's own paint — where it hangs
 * below the bar, the page's words show through it sharp (the activity panel and
 * both phone sheets did, ADR-060's "a pane inside a pane"). Checked with every
 * dialog, menu and sheet open, and on every page at rest.
 *
 * @param {import('playwright-core').Page} page
 */
async function strandedGlass(page) {
  return page.evaluate((tolerance) => {
    const blurred = (n) => {
      const style = getComputedStyle(n);
      const filter = style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter');
      return Boolean(filter) && filter !== 'none';
    };
    const describe = (el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').filter(Boolean).slice(0, 2).join('.')}`;
    const found = [];
    for (const el of document.body.querySelectorAll('*')) {
      if (!blurred(el)) continue;
      let root = el.parentElement;
      while (root && !blurred(root)) root = root.parentElement;
      if (!root) continue;
      const pane = el.getBoundingClientRect();
      if (pane.width < 1 || pane.height < 1) continue;
      const box = root.getBoundingClientRect();
      const outside = Math.max(box.left - pane.left, pane.right - box.right, box.top - pane.top, pane.bottom - box.bottom);
      if (outside > tolerance) found.push(`${describe(el)} hangs ${Math.round(outside)}px outside ${describe(root)}, the only thing it can blur`);
    }
    return found.slice(0, 5);
  }, COLLISION_TOLERANCE_PX);
}

/**
 * No pane of glass sits under something that fades (ADR-089, `BUG-17`). An
 * element whose opacity is below 1, or that has an animation on opacity at all,
 * is the backdrop root of everything inside it: a pane under it blurs nothing
 * while it fades, then snaps to its real colour. Every reveal is faded halfway
 * (`--reveal: 0.5`, what `lib/motion.ts` animates), and then:
 *   · no pane has an ancestor, up to the pane that blurs for it, whose opacity
 *     is under 1, that has an animation on opacity, an opacity a script writes
 *     inline, or `will-change: opacity`;
 *   · nothing visible inside a reveal is left at full opacity — its words, and
 *     every box that paints — or it would appear at once while the rest fades.
 *
 * @param {import('playwright-core').Page} page
 */
async function fadingGlass(page) {
  return page.evaluate(() => {
    const blurred = (n) => {
      const style = getComputedStyle(n);
      const filter = style.backdropFilter || style.getPropertyValue('-webkit-backdrop-filter');
      return Boolean(filter) && filter !== 'none';
    };
    // the ink pane is opaque: what is inside it reads only the pane, at any opacity
    const boundary = (n) => blurred(n) || n.classList.contains('on-ink');
    const describe = (el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').filter(Boolean).slice(0, 2).join('.')}`;
    const animatesOpacity = (n) =>
      n.getAnimations().some((a) => {
        const effect = /** @type {KeyframeEffect | null} */ (a.effect);
        return Boolean(effect) && effect.getKeyframes().some((frame) => 'opacity' in frame);
      });
    const fadesWhy = (n) => {
      const style = getComputedStyle(n);
      if (Number(style.opacity) < 1) return `fades (opacity ${style.opacity} with every reveal halfway)`;
      if (n.style.opacity !== '') return 'has its opacity written by a script';
      if (style.willChange.includes('opacity')) return 'declares will-change: opacity';
      if (animatesOpacity(n)) return 'has an animation on opacity';
      return '';
    };
    const paints = (el) => {
      const style = getComputedStyle(el);
      if (style.visibility === 'hidden') return false;
      const alpha = (color) => {
        const m = color.match(/rgba?\(([^)]+)\)/);
        if (!m) return 0;
        const parts = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
        return parts.length > 3 ? parts[3] : 1;
      };
      if (alpha(style.backgroundColor) > 0 || style.backgroundImage !== 'none' || style.boxShadow !== 'none') return true;
      if (parseFloat(style.borderTopWidth) > 0 && alpha(style.borderTopColor) > 0) return true;
      return ['IMG', 'SVG', 'svg', 'VIDEO', 'CANVAS', 'PICTURE'].includes(el.tagName);
    };
    const reveals = Array.from(document.querySelectorAll('[data-reveal]')).filter((el) => el.getClientRects().length > 0);
    const saved = reveals.map((el) => /** @type {const} */ ([el, el.style.getPropertyValue('--reveal'), el.style.getPropertyPriority('--reveal')]));
    for (const el of reveals) /** @type {HTMLElement} */ (el).style.setProperty('--reveal', '0.5', 'important');
    // a transition reads its start value until it has run, and one that waits (a delay) starts even where the
    // reduced-motion clamp gives it no length: finish them, so what is measured is the half-faded page
    for (const animation of document.getAnimations()) if (animation instanceof CSSTransition) animation.finish();
    const found = [];
    try {
      for (const pane of document.body.querySelectorAll('*')) {
        if (!blurred(pane)) continue;
        const box = pane.getBoundingClientRect();
        if (box.width < 1 || box.height < 1) continue;
        for (let n = pane.parentElement; n && n !== document.body; n = n.parentElement) {
          if (boundary(n)) break;
          const why = fadesWhy(n);
          if (why) {
            found.push(`${describe(pane)} sits inside ${describe(n)}, which ${why}: the pane blurs nothing while it does`);
            break;
          }
        }
      }
      // what a reveal shows, faded from inside the reveal only: an ancestor's own fade must not hide a part left out
      const fadeWithin = (el, reveal) => {
        let opacity = 1;
        for (let n = el; n; n = n.parentElement) {
          opacity *= Number(getComputedStyle(n).opacity);
          if (n === reveal) break;
        }
        return opacity;
      };
      for (const reveal of reveals) {
        const walker = document.createTreeWalker(reveal, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          const el = node.nodeType === Node.TEXT_NODE ? node.parentElement : /** @type {Element} */ (node);
          if (!el) continue;
          const visible = node.nodeType === Node.TEXT_NODE ? (node.textContent ?? '').trim() !== '' : paints(el);
          const box = el.getBoundingClientRect();
          // a 1px box is the screen-reader-only kind, which nobody sees appear
          if (!visible || box.width <= 1 || box.height <= 1) continue;
          if (fadeWithin(el, reveal) > 0.99) {
            const what = node.nodeType === Node.TEXT_NODE ? `the words "${(node.textContent ?? '').trim().slice(0, 30)}"` : describe(el);
            found.push(`${what} inside ${describe(reveal)} never fade: they appear at once while the rest of it fades`);
            break;
          }
        }
      }
    } finally {
      for (const [el, value, priority] of saved) {
        if (value) /** @type {HTMLElement} */ (el).style.setProperty('--reveal', value, priority);
        else /** @type {HTMLElement} */ (el).style.removeProperty('--reveal');
      }
    }
    return found.slice(0, 5);
  });
}

/** How far apart the drawn areas in one row of logos may be: rounding to whole pixels moves a small logo by a few percent. */
const LOGO_AREA_SPREAD = 1.1;

/**
 * Every row of logos marked `data-equal-logos` draws them at one area (ADR-124, ADR-125). The sizing arithmetic has a
 * unit test; what it cannot see is a page squeezing one logo at some width, as the partners wall's cells did to
 * Anthropic's at 390 (`ME-153`). An image the page hides draws nothing and is left out.
 * @param {import('playwright-core').Page} page
 */
function unequalLogos(page) {
  return page.evaluate((spread) => {
    /** @type {string[]} */
    const found = [];
    for (const row of document.querySelectorAll('[data-equal-logos]')) {
      const logos = [...row.querySelectorAll('img')]
        .map((img) => {
          const box = img.getBoundingClientRect();
          return { name: img.getAttribute('alt') || img.getAttribute('src') || 'a logo', area: box.width * box.height };
        })
        .filter((logo) => logo.area > 0);
      if (logos.length < 2) continue;
      const least = logos.reduce((a, b) => (b.area < a.area ? b : a));
      const most = logos.reduce((a, b) => (b.area > a.area ? b : a));
      if (most.area / least.area > spread) found.push(`a row of logos is not one size: ${most.name} draws ${Math.round(most.area)} px² and ${least.name} ${Math.round(least.area)} px²`);
    }
    return found;
  }, LOGO_AREA_SPREAD);
}

/** @param {import('playwright-core').Page} page @param {Locate} spec */
function locate(page, spec) {
  if (spec.css) return page.locator(spec.css).filter({ visible: true }).first();
  const named = page.getByRole(spec.role ?? 'button', { name: spec.name, exact: spec.exact ?? false });
  const narrowed = spec.expanded === undefined ? named : named.and(page.locator(`[aria-expanded="${spec.expanded}"]`));
  return narrowed.filter({ visible: true }).first();
}

/**
 * Presses a control the way a person does: a click, or for a hold-to-confirm button (`HoldButton`, ADR-124) Space
 * kept down until the button leaves the page, which it does once it has filled and its window has moved on. A hold
 * that never fills fails here, by its time limit, rather than letting the dialog be measured on the wrong face.
 * Not named `press`: the code graph reads every `keyboard.press` call as a call to a function of that name.
 * @param {import('playwright-core').Page} page @param {Locate} spec
 */
async function pressControl(page, spec) {
  const target = locate(page, spec);
  if (!spec.hold) return target.click();
  await target.focus();
  await page.keyboard.down('Space');
  try {
    await target.waitFor({ state: 'detached', timeout: HOLD_TIMEOUT_MS });
  } finally {
    await page.keyboard.up('Space');
  }
}

/** Polls until `predicate` holds in the page, or the time runs out. @returns {Promise<boolean>} */
async function within(page, predicate, arg, timeout) {
  try {
    await page.waitForFunction(predicate, arg, { timeout, polling: 50 });
    return true;
  } catch {
    return false;
  }
}

/** How many frames the page has drawn since it was first asked. @param {import('playwright-core').Page} page @returns {Promise<number>} */
function framesDrawn(page) {
  return page.evaluate(() => {
    const counted = /** @type {Window & { __uiFrames?: number }} */ (window);
    if (counted.__uiFrames === undefined) {
      counted.__uiFrames = 0;
      const tick = () => {
        counted.__uiFrames = (counted.__uiFrames ?? 0) + 1;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
    return counted.__uiFrames;
  });
}

/** Whether `predicate` comes to hold after a press, a slow page given its frames as well as its time (`ui-check-waits.mjs`). @returns {Promise<boolean>} */
function answers(page, predicate, arg) {
  return answered({ holds: (ms) => within(page, predicate, arg, ms), frames: () => framesDrawn(page) });
}

/** Where focus is, in words, for a failure message. @param {import('playwright-core').Page} page */
function focusNow(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return '<body>';
    const words = (el.getAttribute('aria-label') ?? el.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
    return `${el.tagName.toLowerCase()} "${words}"`;
  });
}

/** What the keyboard can stop on: the list `lib/useDialog.ts` walks, so the two agree on a dialog's ends. */
const TAB_STOPS = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
/** The most presses one direction is walked for: past both ends of a small dialog, up to the end of a long one. */
const TAB_WALK_MAX = 6;
/** Where the page keeps the count of Tab presses it heard while a dialog is walked (`tabEscapes`). */
const TABS_HEARD = '__uiCheckTabsHeard';

/** How many Tab presses the page has heard since `tabEscapes` began to count. @param {import('playwright-core').Page} page */
function tabsHeard(page) {
  return page.evaluate((key) => Number(Reflect.get(window, key) ?? 0), TABS_HEARD);
}

/**
 * Tab and Shift+Tab stay in the dialog on top, past both of its ends. A part of it the keyboard cannot reach (what
 * lies under a state that covers the window is inert, a row of tabs keeps one stop) must not let focus out to the
 * page behind: the walk starts where the dialog put focus, goes backwards past its first stop, then forwards past
 * its last. A panel that is not modal (the activity panel) hands Tab back to its button by design, and is not walked.
 *
 * And the page hears every press, counted on the window before anything of the page's own can stop it: a part that
 * keeps the keyboard to itself is one where Escape never reaches the dialog. The browser's own video controls are
 * such a part — focus walked into them, and the clip's window stopped answering Escape (`BUG-41`).
 * @param {import('playwright-core').Page} page
 * @returns {Promise<string | null>} what went wrong, or null
 */
async function tabEscapes(page) {
  const stops = await page.evaluate((selector) => {
    const open = document.querySelectorAll('[role="dialog"]');
    const top = open[open.length - 1];
    if (!top || top.getAttribute('aria-modal') !== 'true') return null;
    return [...top.querySelectorAll(selector)].filter((el) => !el.closest('[inert]') && el.getClientRects().length > 0).length;
  }, TAB_STOPS);
  if (stops === null) return null;
  await page.evaluate((key) => {
    if (Reflect.has(window, key)) return;
    Reflect.set(window, key, 0);
    window.addEventListener('keydown', (event) => {
      if (event.key === 'Tab') Reflect.set(window, key, Number(Reflect.get(window, key)) + 1);
    }, { capture: true });
  }, TABS_HEARD);
  const presses = Math.min(stops + 1, TAB_WALK_MAX);
  for (const key of ['Shift+Tab', 'Tab']) {
    for (let i = 0; i < presses; i += 1) {
      const heard = await tabsHeard(page);
      const from = await focusNow(page);
      await page.keyboard.press(key);
      if ((await tabsHeard(page)) === heard) return `${key} on ${from} never reached the page: that part keeps the keyboard to itself, and Escape pressed there cannot close the dialog`;
      const inside = await page.evaluate(() => {
        const open = document.querySelectorAll('[role="dialog"]');
        return Boolean(open[open.length - 1]?.contains(document.activeElement));
      });
      if (!inside) return `${key} took focus out of the dialog — it is on ${await focusNow(page)}`;
    }
  }
  return null;
}

/**
 * Every visible text run in the viewport: its colour, size and weight, and the
 * boxes of its lines, cut to what its own element and its scrolling ancestors
 * leave visible — the run's element counts too, so words a `truncate` cuts or an
 * `sr-only` box hides are not measured where nobody sees them. A run another
 * layer covers — a heading scrolled under the sticky bar — is left out where it
 * is covered: the reader cannot see it there either. A brand mark
 * (`data-contrast="logo"`) has no contrast requirement (WCAG 1.4.3).
 *
 * @param {import('playwright-core').Page} page
 */
function textRuns(page) {
  return page.evaluate(({ clipped, dockShare }) => {
    const clipOf = (el) => {
      let box = { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        const style = getComputedStyle(n);
        if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
        const r = n.getBoundingClientRect();
        box = { left: Math.max(box.left, r.left), top: Math.max(box.top, r.top), right: Math.min(box.right, r.right), bottom: Math.min(box.bottom, r.bottom) };
      }
      return box;
    };
    const opacityOf = (el) => {
      let opacity = 1;
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) opacity *= Number(getComputedStyle(n).opacity);
      return opacity;
    };
    // What covers the run at a point, or null: the bar, the dock, a pane above it.
    const coverAt = (el, x, y) => {
      const hit = document.elementFromPoint(x, y);
      return hit === null || hit === el || el.contains(hit) || hit.contains(el) ? null : hit;
    };
    // A cover's whole layer: a link inside the sticky bar covers what the bar covers.
    const layerOf = (hit) => {
      for (let n = hit; n && n !== document.body; n = n.parentElement) {
        const { position } = getComputedStyle(n);
        if (position === 'fixed' || position === 'sticky') return n;
      }
      return hit;
    };
    // A layer fixed to the window's bottom across most of its width (the phone's dock), or null. Between it and the
    // window's edge is its margin, where only its shadow falls: a line of the page cut off there was measured 12%
    // darker than its own pane (the wash #e9f1fb read as #ccd3dc), and it is no more readable there than one under
    // the dock. A narrow layer down there (a toast, a floating button) is not one: lines beside it are still read.
    const dock = (() => {
      for (const y of [innerHeight - 24, innerHeight - 48, innerHeight - 72]) {
        const hit = document.elementFromPoint(innerWidth / 2, y);
        if (!hit) continue;
        const layer = layerOf(hit);
        if (getComputedStyle(layer).position !== 'fixed') continue;
        const box = layer.getBoundingClientRect();
        if (box.top > innerHeight / 2 && box.bottom > innerHeight - 40 && box.width > innerWidth * dockShare) return layer;
      }
      return null;
    })();
    const dockTop = dock ? dock.getBoundingClientRect().top : null;
    // the dock's own words are read where they stand; every other line stops at its top
    const underDock = (el) => dock !== null && !dock.contains(el);
    // The part of a line nothing covers: none when its middle is covered, and a
    // line that slides under a bar is cut at the bar's edge — the bar's pixels are
    // not what the words are read against, the reader just does not see them there.
    // A line is also cut at the top of a dock fixed to the window's bottom (`dockTop`).
    const visiblePart = (el, r) => {
      const xs = [r.left + 2, (r.left + r.right) / 2, r.right - 2];
      const middle = (r.top + r.bottom) / 2;
      if (xs.every((x) => coverAt(el, x, middle) !== null)) return null;
      if (dockTop !== null && underDock(el) && r.top >= dockTop) return null;
      let { top, bottom } = r;
      if (dockTop !== null && underDock(el)) bottom = Math.min(bottom, dockTop);
      for (const x of xs) {
        const above = coverAt(el, x, top + 1);
        if (above) top = Math.max(top, layerOf(above).getBoundingClientRect().bottom);
        const below = coverAt(el, x, bottom - 1);
        if (below) bottom = Math.min(bottom, layerOf(below).getBoundingClientRect().top);
      }
      return bottom - top > 2 ? { ...r, top, bottom } : null;
    };
    const describe = (el) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').filter(Boolean).slice(0, 2).join('.')}`;
    const runs = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const text = (node.textContent ?? '').replace(/\s+/g, ' ').trim();
      const el = node.parentElement;
      if (!text || !el || el.closest('script,style,noscript,template,[data-contrast="logo"]')) continue;
      if (!el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const clip = clipOf(el);
      const range = document.createRange();
      range.selectNodeContents(node);
      const rects = Array.from(range.getClientRects())
        .map((r) => ({ left: Math.max(clip.left, r.left), top: Math.max(clip.top, r.top), right: Math.min(clip.right, r.right), bottom: Math.min(clip.bottom, r.bottom) }))
        .filter((r) => r.right - r.left > 2 && r.bottom - r.top > 2)
        .map((r) => visiblePart(el, r))
        .filter((r) => r !== null);
      if (rects.length === 0) continue;
      const style = getComputedStyle(el);
      // a word painted by a clipped background is measured by its `color`, the paint's lightest stop; its paint leaves the photograph
      for (let n = el; n && n !== document.body; n = n.parentElement) {
        const own = getComputedStyle(n);
        if (own.backgroundClip === 'text' || own.webkitBackgroundClip === 'text') {
          n.setAttribute(clipped, '');
          break;
        }
      }
      runs.push({ text: text.slice(0, 40), where: describe(el), color: style.color, size: parseFloat(style.fontSize), weight: Number(style.fontWeight) || 400, opacity: opacityOf(el), rects });
    }
    return runs;
  }, { clipped: CLIPPED_TEXT_ATTR, dockShare: DOCK_MIN_WIDTH_SHARE });
}

/**
 * Each run's colour against the photograph of what is behind it (taken with the
 * words transparent), measured in the page — it decodes its own screenshot, so
 * the check needs no image library.
 *
 * @param {import('playwright-core').Page} page @param {Awaited<ReturnType<typeof textRuns>>} runs @param {Buffer} photo
 */
function contrastOf(page, runs, photo) {
  return page.evaluate(
    async ({ runs: list, png, percentile, inset, normal, large }) => {
      const bytes = Uint8Array.from(atob(png), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) return [];
      context.drawImage(bitmap, 0, 0);
      const scale = bitmap.width / innerWidth;
      const channel = (c) => {
        const v = c / 255;
        return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
      };
      const luminance = (r, g, b) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
      const found = [];
      for (const run of list) {
        const m = run.color.match(/rgba?\(([^)]+)\)/);
        if (!m) continue;
        const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
        const alpha = a * run.opacity;
        if (alpha < 0.05) continue;
        const ratios = [];
        for (const box of run.rects) {
          // the band the glyphs stand in, on whole pixels inside it
          const cut = (box.bottom - box.top) * inset;
          const x0 = Math.floor(box.left * scale);
          const y0 = Math.ceil((box.top + cut) * scale);
          const w = Math.max(1, Math.ceil(box.right * scale) - x0);
          const h = Math.max(1, Math.floor((box.bottom - cut) * scale) - y0);
          const data = context.getImageData(x0, y0, w, h).data;
          for (let i = 0; i < data.length; i += 8) {
            const [br, bg, bb] = [data[i], data[i + 1], data[i + 2]];
            const text = luminance(r * alpha + br * (1 - alpha), g * alpha + bg * (1 - alpha), b * alpha + bb * (1 - alpha));
            const back = luminance(br, bg, bb);
            ratios.push({ ratio: (Math.max(text, back) + 0.05) / (Math.min(text, back) + 0.05), behind: [br, bg, bb] });
          }
        }
        if (ratios.length === 0) continue;
        ratios.sort((x, y) => x.ratio - y.ratio);
        const { ratio, behind } = ratios[Math.floor(ratios.length * percentile)];
        const need = run.size >= 24 || (run.size >= 18.66 && run.weight >= 700) ? large : normal;
        // the colour measured behind the words is named: a finding then says whether it is the pane, the sky or something laid over them
        const hex = `#${behind.map((c) => c.toString(16).padStart(2, '0')).join('')}`;
        if (ratio < need) found.push({ key: `${run.text}|${run.where}|${run.size}`, message: `"${run.text}" (${run.where}, ${run.size}px, ${run.color}) is ${ratio.toFixed(2)}:1 over what is behind it (${hex}), needs ${need}:1` });
      }
      return found;
    },
    { runs, png: photo.toString('base64'), percentile: CONTRAST_PERCENTILE, inset: CONTRAST_GLYPH_BAND_INSET, normal: CONTRAST_NORMAL, large: CONTRAST_LARGE },
  );
}

/** The viewport's text runs once it has stopped moving (`CONTRAST_SETTLE_*`). @param {import('playwright-core').Page} page */
async function settledRuns(page) {
  let runs = await textRuns(page);
  for (let i = 0; i < CONTRAST_SETTLE_TRIES; i += 1) {
    await page.waitForTimeout(CONTRAST_SETTLE_STEP_MS);
    const again = await textRuns(page);
    if (JSON.stringify(again) === JSON.stringify(runs)) return again;
    runs = again;
  }
  return runs;
}

/** The viewport's words, then a photograph of it without them, measured. @param {import('playwright-core').Page} page */
async function lookOnce(page) {
  const runs = await settledRuns(page);
  if (runs.length === 0) return [];
  await page.evaluate((name) => document.documentElement.classList.add(name), NO_TEXT_CLASS);
  const photo = await page.screenshot({ type: 'png' });
  await page.evaluate((name) => document.documentElement.classList.remove(name), NO_TEXT_CLASS);
  return contrastOf(page, runs, photo);
}

/** Every viewport of the page, top to bottom; a run is reported only when two looks agree (`CONTRAST_SECOND_LOOK_MS`). @param {import('playwright-core').Page} page */
async function pixelContrast(page) {
  await page.addStyleTag({ content: CONTRAST_STYLE });
  const height = page.viewportSize()?.height ?? HEIGHT;
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  /** @type {string[]} */
  const found = [];
  for (let top = 0; top < total; top += height) {
    await page.evaluate((y) => window.scrollTo(0, y), top);
    await page.waitForTimeout(CONTRAST_SCROLL_REST_MS);
    const first = await lookOnce(page);
    if (first.length === 0) continue;
    await page.waitForTimeout(CONTRAST_SECOND_LOOK_MS);
    const second = new Map((await lookOnce(page)).map((finding) => [finding.key, finding.message]));
    for (const { key } of first) {
      const message = second.get(key);
      if (message !== undefined && !found.includes(message)) found.push(message);
    }
  }
  return found.slice(0, 6);
}

// ── the checks ──────────────────────────────────────────────────────────────

/**
 * A page's findings, from a look that is tried once more when it throws (`measuredOnceMore`, W-195): a look that
 * threw twice is the page's one failure, and the first throw of a page that was tried again goes to `retried`.
 *
 * @param {import('playwright-core').BrowserContext} context
 * @param {string} where the page and its window, as every line about it begins
 * @param {(page: import('playwright-core').Page) => Promise<string[]>} look
 * @param {{ failures: string[], retried: string[] }} lines
 */
async function lookAt(context, where, look, { failures, retried }) {
  try {
    const findings = await measuredOnceMore(() => context.newPage(), look, (why) => retried.push(`${where} ${why}`));
    for (const finding of findings) failures.push(`${where} ${finding}`);
  } catch (error) {
    failures.push(`${where} did not load: ${firstLine(error)}`);
  }
}

/** @param {import('playwright-core').Browser} browser */
async function checkPages(browser) {
  /** @type {{ failures: string[], retried: string[] }} */
  const lines = { failures: [], retried: [] };
  let count = 0;
  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      const context = await newContext(browser, locale, width);
      const queue = pageUrls(locale);
      const worker = async () => {
        for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
          await lookAt(
            context,
            `${path} [${locale} ${width}]`,
            async (page) => {
              const errors = collectErrors(page);
              await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
              const unsettled = await revealAll(page);
              const logged = path === NOT_FOUND_PATH ? errors.filter((e) => !/status of 404/.test(e)) : errors;
              return [...unsettled, ...(await axeFindings(page)), ...(await overflow(page)), ...(await collisions(page)), ...(await unequalLogos(page)), ...(await page.evaluate(brokenIds)), ...(await strandedGlass(page)), ...(await fadingGlass(page)), ...logged];
            },
            lines,
          );
          count += 1;
        }
      };
      await Promise.all(Array.from({ length: PAGE_CONCURRENCY }, worker));
      await context.close();
    }
  }
  return { name: 'pages', count, ...lines };
}

/** The pages again, at the first and last width: the words measured on their pixels. @param {import('playwright-core').Browser} browser */
async function checkContrast(browser) {
  /** @type {{ failures: string[], retried: string[] }} */
  const lines = { failures: [], retried: [] };
  let count = 0;
  const widths = [...new Set([WIDTHS[0], WIDTHS[WIDTHS.length - 1]])];
  for (const locale of LOCALES) {
    for (const width of widths) {
      const context = await newContext(browser, locale, width);
      const queue = pageUrls(locale);
      const worker = async () => {
        for (let path = queue.shift(); path !== undefined; path = queue.shift()) {
          await lookAt(
            context,
            `${path} [${locale} ${width}]`,
            async (page) => {
              await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
              await revealAll(page);
              return pixelContrast(page);
            },
            lines,
          );
          count += 1;
        }
      };
      await Promise.all(Array.from({ length: PAGE_CONCURRENCY }, worker));
      await context.close();
    }
  }
  return { name: 'contrast', count, ...lines };
}

/**
 * The landing as a visitor without the reduced-motion setting gets it — every
 * other group runs with motion reduced, which is the still hero and ordinary
 * scrolling. Here the live hero may start (or fall back to its still when the
 * browser has no fast WebGL, as a headless one does) and the blocks move with
 * the scroll: no error, no axe finding, nothing wider than the window, in both
 * languages.
 *
 * @param {import('playwright-core').Browser} browser
 */
/** The owner's window: a wide one, where a block is short against the screen and the next one shows. */
const STAGE_WIDE = { width: 1920, height: 950 };
/** How long an arriving block's objects take to all be in place: the last one's delay plus its entrance. */
const STAGE_SETTLE_MS = 1_800;
/** How far below its place an object waits (`STAGE.rise`, lib/motion.ts). */
const STAGE_RISE_PX = 44;

/**
 * Every landing block, scrolled to the top of the screen under the bar: every
 * object of it whose place is clear of the window's bottom eighth has arrived,
 * and its column is at rest. An object the stage still holds below (`before`)
 * is invisible, so a block whose last line sits under the stage's bottom margin
 * reads as cut short; a column left a hair short of its place keeps a scale
 * that softens its type.
 *
 * @param {import('playwright-core').Page} page
 * @returns {Promise<string[]>}
 */
async function stageFindings(page) {
  /** @type {string[]} */
  const findings = [];
  const blocks = await page.evaluate(() => Array.from(document.querySelectorAll('main [data-block]')).map((b) => /** @type {HTMLElement} */ (b).dataset.block ?? ''));
  for (const block of blocks) {
    await page.evaluate((id) => {
      const el = document.querySelector(`[data-block="${id}"]`);
      if (!el) return;
      const pad = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
      window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - pad, behavior: 'instant' });
    }, block);
    await page.waitForTimeout(STAGE_SETTLE_MS);
    const seen = await page.evaluate(({ id, rise }) => {
      const el = document.querySelector(`[data-block="${id}"]`);
      if (!el) return { hidden: 0, restless: '' };
      // An object waiting below the stage is drawn `rise` pixels low, so one whose place is right at the
      // bottom edge waits for a little more scroll, by design. One whose place is clear of the bottom
      // eighth must have arrived: that is where a stage margin wider than a block's padding shows.
      const inWindow = (r) => r.top - rise < window.innerHeight * 0.88;
      const hidden = Array.from(el.querySelectorAll('[data-reveal]')).filter((r) => inWindow(r.getBoundingClientRect()) && Number(getComputedStyle(r).opacity) < 0.99).length;
      const stage = el.querySelector('[data-stage]');
      const rest = stage ? getComputedStyle(stage) : null;
      return {
        hidden,
        restless: rest && (rest.opacity !== '1' || rest.transform !== 'none') ? `${rest.opacity} ${rest.transform}` : '',
      };
    }, { id: block, rise: STAGE_RISE_PX });
    if (seen.hidden > 0) findings.push(`block "${block}": ${seen.hidden} object(s) in the window still hidden`);
    if (seen.restless) findings.push(`block "${block}": its column is not at rest at the top of the screen (${seen.restless})`);
  }
  return findings;
}

/** How long the header's sentence has to become the slogan, its hold (2.4 s, `SLOGAN_HOLD_MS`) included. */
const SLOGAN_MOVE_TIMEOUT_MS = 15_000;
/** How long the words' spring takes to come to rest once they have set off. */
const SLOGAN_REST_MS = 1_500;
/** How long the way picker has to show a way that is not the chosen one: its first turn comes after one 4 s beat. */
const PICKER_TURN_TIMEOUT_MS = 15_000;
/** How long a stopped picker is watched: two of the page's 4 s beats and a second over. */
const PICKER_HOLD_MS = 9_000;
/** A phone short enough that the header fills it, with the picker far below. */
const PICKER_AWAY_WINDOW = { width: 390, height: 600 };
/** How long the picker's observer has to report that it left the window. */
const PICKER_AWAY_REPORT_MS = 500;
/** How long the picker's list takes to open, its rows arriving one after another. */
const PICKER_LIST_MS = 1_000;

/**
 * A context with motion allowed, set up as the landing's first motion look is.
 * @param {import('playwright-core').Browser} browser @param {'en' | 'ar'} locale @param {number} width
 */
async function movingContext(browser, locale, width) {
  const context = await openContext(browser, { viewport: { width, height: HEIGHT }, reducedMotion: 'no-preference' });
  await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: BASE }]);
  await context.addInitScript({ content: AXE_SOURCE });
  return context;
}

/**
 * A click that says what could not be pressed: the first line of Playwright's own error names no control.
 * @param {import('playwright-core').Locator} target @param {string} what
 */
async function clickNamed(target, what) {
  try {
    await target.click({ timeout: ACTION_TIMEOUT_MS });
  } catch (error) {
    throw new Error(`${what} could not be pressed: ${firstLine(error)}`);
  }
}

/**
 * The workflow page's header (ADR-173): it opens on its sentence, which becomes the slogan once: three words on one
 * line in reading order, the band no taller or shorter, and no replay after a change of tab. The first reading
 * does not wait for the network to rest, since the sentence stands for only 2.4 s after the page wakes.
 *
 * @param {import('playwright-core').Page} page @param {'en' | 'ar'} locale
 * @returns {Promise<string[]>}
 */
async function sloganFindings(page, locale) {
  /** @type {string[]} */
  const findings = [];
  await page.goto(`${BASE}${clipsPreview(locale)}`, { waitUntil: 'domcontentloaded', timeout: NAVIGATION_TIMEOUT_MS });
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const slogan = page.locator('[data-slogan]');
  const first = await slogan.getAttribute('data-slogan');
  if (first !== 'sentence') findings.push(`the header did not open on its sentence (data-slogan="${first}" at the first reading)`);
  const band = page.locator('section').filter({ has: slogan }).first();
  const height = (await band.boundingBox())?.height ?? 0;
  try {
    await page.locator("[data-slogan='moved']").waitFor({ state: 'attached', timeout: SLOGAN_MOVE_TIMEOUT_MS });
  } catch {
    return [...findings, `the sentence never became the slogan in ${SLOGAN_MOVE_TIMEOUT_MS / 1000} s`];
  }
  await page.waitForTimeout(SLOGAN_REST_MS);
  const after = (await band.boundingBox())?.height ?? 0;
  if (Math.abs(after - height) > 1) findings.push(`the header's band went from ${height} px tall to ${after} px as the words moved`);
  const words = await page.locator('[data-slogan-word]').evaluateAll((all) => all.map((el) => el.getBoundingClientRect()).map(({ left, top }) => ({ left, top })));
  const tops = words.map((word) => word.top);
  if (words.length !== 3) findings.push(`the slogan has ${words.length} words, not 3`);
  else if (Math.max(...tops) - Math.min(...tops) > 2) findings.push(`the slogan's words are not on one line (tops ${tops.map(Math.round).join(', ')})`);
  const forward = locale === 'ar' ? -1 : 1;
  if (words.some((word, i) => i > 0 && (word.left - words[i - 1].left) * forward <= 0)) {
    findings.push(`the slogan's words are not in reading order (lefts ${words.map((word) => Math.round(word.left)).join(', ')})`);
  }
  await clickNamed(page.locator("[role='tab'][id$='-history']"), 'the History tab');
  await clickNamed(page.locator("[role='tab'][id$='-add']"), 'the Add content tab');
  const back = await slogan.getAttribute('data-slogan');
  if (back !== 'moved') findings.push(`a change of tab put the header back on its sentence (data-slogan="${back}")`);
  return findings;
}

/**
 * The way picker (ADR-173): untouched, its face turns through the ways, and it stops five times over: it holds
 * under the pointer and off screen, and shows the chosen way while it has focus, while the header's motion is
 * paused and while the window is hidden. A face that never turns ends the look, since no stop can be judged.
 *
 * @param {import('playwright-core').Page} page @param {'en' | 'ar'} locale
 * @param {string[]} findings added to as it goes, so what was found before a throw is kept
 */
async function lookAtPicker(page, locale, findings) {
  await page.goto(`${BASE}${clipsPreview(locale)}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
  const picker = page.locator('[data-way-face]');
  const field = picker.locator('[role="combobox"]');
  const face = () => picker.getAttribute('data-way-face');
  const centre = () => picker.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  /** Waits, in view and away from the pointer, for a face that is not the chosen way. @param {string} stop the one about to be tried */
  const turned = async (stop) => {
    await page.mouse.move(0, 0);
    await centre();
    const turning = await within(page, () => document.querySelector('[data-way-face]')?.getAttribute('data-way-face') !== 'upload', undefined, PICKER_TURN_TIMEOUT_MS);
    if (!turning) throw new Error(`the picker never turns (waiting to see it stop ${stop})`);
  };
  // watched the whole time, not only at its end: three turns of three ways come back to the same face
  const holds = async (/** @type {string} */ stop) => {
    const was = await face();
    const changed = await within(page, (from) => document.querySelector('[data-way-face]')?.getAttribute('data-way-face') !== from, was, PICKER_HOLD_MS);
    if (changed) findings.push(`the picker did not stop ${stop}: its face left "${was}"`);
  };
  const rests = async (/** @type {string} */ stop) => {
    await page.waitForTimeout(SETTLE_MS);
    const shown = await face();
    if (shown !== 'upload') findings.push(`the picker did not go back to the chosen way ${stop}: its face shows "${shown}"`);
  };
  const headerButton = (/** @type {keyof typeof MESSAGES.en} */ key) =>
    clickNamed(page.getByRole('button', { name: label(locale, key), exact: true }), `the header's "${label(locale, key)}" button`);

  await turned('under the pointer');
  await picker.hover();
  await holds('under the pointer');

  await turned('with focus');
  await field.focus();
  await rests('with focus');
  await holds('with focus');
  await field.blur();

  await turned('on the pause button');
  await headerButton('lts.platforms.pause');
  // the press scrolled up to the header: back to the picker, or being off screen is what holds it
  await page.mouse.move(0, 0);
  await centre();
  await rests('on the pause button');
  await holds('on the pause button');
  await headerButton('lts.platforms.play');

  await turned('in a hidden window');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await rests('in a hidden window');
  await page.evaluate(() => {
    Reflect.deleteProperty(document, 'visibilityState');
    document.dispatchEvent(new Event('visibilitychange'));
  });

  await turned('off screen');
  await page.mouse.move(0, 0);
  await page.setViewportSize(PICKER_AWAY_WINDOW);
  await page.locator('h1').first().evaluate((el) => el.scrollIntoView({ block: 'start' }));
  const top = await picker.evaluate((el) => el.getBoundingClientRect().top);
  if (top < PICKER_AWAY_WINDOW.height) findings.push(`the picker is still on screen with the title in view (its top is at ${Math.round(top)} px)`);
  await page.waitForTimeout(PICKER_AWAY_REPORT_MS);
  await holds('off screen');

  await page.setViewportSize({ width: WIDTHS[0], height: HEIGHT });
  await centre();
  await clickNamed(field, 'the picker');
  await page.waitForTimeout(PICKER_LIST_MS);
  for (const finding of [...(await axeFindings(page)), ...(await overflow(page)), ...(await collisions(page)), ...(await fadingGlass(page))]) {
    findings.push(`with the picker's list open: ${finding}`);
  }
  await page.keyboard.press('Escape');
}

/**
 * The header's slogan at every width and the way picker at the first, in both languages, with motion allowed.
 * @param {import('playwright-core').Browser} browser @param {string[]} failures
 * @returns {Promise<number>} how many looks were taken
 */
async function checkWorkflowMotion(browser, failures) {
  let count = 0;
  /** @param {'en' | 'ar'} locale @param {number} width @param {string} what @param {(page: import('playwright-core').Page, findings: string[]) => Promise<void>} look */
  const take = async (locale, width, what, look) => {
    const context = await movingContext(browser, locale, width);
    const page = await context.newPage();
    const errors = collectErrors(page);
    /** @type {string[]} */
    const findings = [];
    try {
      await look(page, findings);
    } catch (error) {
      findings.push(`stopped before its end: ${firstLine(error)}`);
    } finally {
      for (const finding of [...findings, ...errors]) failures.push(`/design-preview/clips [${locale} ${width}, ${what}] ${finding}`);
      count += 1;
      await context.close();
    }
  };
  for (const locale of LOCALES) {
    for (const width of WIDTHS) {
      await take(locale, width, 'slogan', async (page, findings) => {
        findings.push(...(await sloganFindings(page, locale)));
        findings.push(...(await revealAll(page)));
        findings.push(...(await axeFindings(page)), ...(await overflow(page)), ...(await collisions(page)), ...(await fadingGlass(page)));
      });
    }
    await take(locale, WIDTHS[0], 'picker', (page, findings) => lookAtPicker(page, locale, findings));
  }
  return count;
}

async function checkMotion(browser) {
  /** @type {string[]} */
  const failures = [];
  let count = 0;
  for (const locale of LOCALES) {
    const context = await openContext(browser, { viewport: { width: WIDTHS[0], height: HEIGHT }, reducedMotion: 'no-preference' });
    await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: BASE }]);
    await context.addInitScript({ content: AXE_SOURCE });
    const page = await context.newPage();
    const errors = collectErrors(page);
    try {
      await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
      await page.waitForTimeout(SECOND_LOOK_MS);
      const unsettled = await revealAll(page);
      const findings = [...unsettled, ...(await axeFindings(page)), ...(await overflow(page)), ...(await collisions(page)), ...(await fadingGlass(page)), ...errors];
      for (const finding of findings) failures.push(`/ [${locale} ${WIDTHS[0]}, motion] ${finding}`);
    } catch (error) {
      failures.push(`/ [${locale} ${WIDTHS[0]}, motion] did not load: ${String(error).split('\n')[0]}`);
    } finally {
      count += 1;
      await context.close();
    }
  }
  for (const locale of LOCALES) {
    for (const size of [{ width: WIDTHS[0], height: HEIGHT }, STAGE_WIDE]) {
      const context = await openContext(browser, { viewport: size, reducedMotion: 'no-preference' });
      await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: BASE }]);
      const page = await context.newPage();
      const where = `/ [${locale} ${size.width}x${size.height}, stage]`;
      try {
        await page.goto(`${BASE}/`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
        for (const finding of await stageFindings(page)) failures.push(`${where} ${finding}`);
      } catch (error) {
        failures.push(`${where} did not load: ${String(error).split('\n')[0]}`);
      } finally {
        count += 1;
        await context.close();
      }
    }
  }
  count += await checkWorkflowMotion(browser, failures);
  return { name: 'motion', count, failures };
}

/** The dashboard pages looked at on a wide desk screen: a plain one, a workflow's own page, and a list. */
const WIDE_PAGES = /** @type {const} */ (['overview', 'clips', 'runs']);
/** How far from a window's edge the shell may stand: a scroll bar's width, and a pixel of rounding. */
const WIDE_EDGE_PX = 20;

/**
 * The dashboard on a wide desk screen (1920, the owner's own): the rail stands at the window's edge and the bar
 * reaches the other one. Every other width the pages are measured at is narrower than the shell's old cap of 1440,
 * which is how the whole dashboard stood 233 px in from both edges without a check saying so (2026-11-18).
 *
 * @param {import('playwright-core').Browser} browser
 */
async function checkWide(browser) {
  /** @type {string[]} */
  const failures = [];
  let count = 0;
  for (const locale of LOCALES) {
    const context = await openContext(browser, { viewport: STAGE_WIDE, reducedMotion: 'reduce' });
    await context.addCookies([{ name: LOCALE_COOKIE, value: locale, url: BASE }]);
    for (const id of WIDE_PAGES) {
      const page = await context.newPage();
      const where = `/design-preview/${id} [${locale} ${STAGE_WIDE.width}, wide]`;
      try {
        await page.goto(`${BASE}/design-preview/${id}?state=active&locale=${locale}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
        const gaps = await page.evaluate(() => {
          const rail = document.querySelector('aside')?.getBoundingClientRect();
          const bar = document.querySelector('header')?.getBoundingClientRect();
          if (!rail || !bar) return null;
          const rtl = document.documentElement.dir === 'rtl';
          const width = document.documentElement.clientWidth;
          // the rail at the reading side's edge, the bar from the rail to the other edge
          return { rail: Math.round(rtl ? width - rail.right : rail.left), bar: Math.round(rtl ? bar.left : width - bar.right), shell: Math.round(rtl ? rail.left - bar.right : bar.left - rail.right) };
        });
        if (!gaps) failures.push(`${where} has no rail or no bar to measure`);
        else {
          if (gaps.rail > WIDE_EDGE_PX) failures.push(`${where} the rail stands ${gaps.rail} px in from the window's edge`);
          if (gaps.bar > WIDE_EDGE_PX) failures.push(`${where} the bar stops ${gaps.bar} px short of the window's edge`);
          if (Math.abs(gaps.shell) > 1) failures.push(`${where} the bar and the rail are ${gaps.shell} px apart`);
        }
        for (const finding of await overflow(page)) failures.push(`${where} ${finding}`);
      } catch (error) {
        failures.push(`${where} did not load: ${String(error).split('\n')[0]}`);
      } finally {
        count += 1;
        await page.close();
      }
    }
    await context.close();
  }
  return { name: 'wide', count, failures };
}

/** The dialogs the run opens: every one, or those whose name holds `UI_CHECK_DIALOG`; none at all is a mistake, said. */
function chosenDialogs() {
  if (!DIALOG_WORDS) return DIALOGS;
  const chosen = DIALOGS.filter((dialog) => dialog.name.toLowerCase().includes(DIALOG_WORDS));
  if (chosen.length === 0) throw new Error(`UI_CHECK_DIALOG matched no dialog. The names: ${DIALOGS.map((dialog) => dialog.name).join(' · ')}`);
  return chosen;
}

/**
 * The tour that opens by itself on a first visit has every step the tour taken by hand has. It opens in the moment
 * the page is taken over, when the ids of the page change (`useSteadyId`), and a step whose part is looked for by an
 * id the page does not hold yet is left out without a word.
 *
 * @param {import('playwright-core').Page} page @param {'en' | 'ar'} locale
 * @returns {Promise<string[]>}
 */
async function firstTourFindings(page, locale) {
  const place = page.locator('[role="dialog"] .eyebrow .tnum');
  await page.goto(`${BASE}${clipsPreview(locale)}&tour=first`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
  const alone = await place.innerText();
  await page.keyboard.press('Escape');
  await place.waitFor({ state: 'detached' });
  await locate(page, { name: label(locale, 'lts.how.tour') }).click();
  const asked = await place.innerText();
  return alone === asked ? [] : [`it opens at "${alone}", and at "${asked}" when it is taken by hand`];
}

/** @param {import('playwright-core').Browser} browser */
async function checkDialogs(browser) {
  /** @type {string[]} */
  const failures = [];
  let count = 0;
  for (const locale of LOCALES) {
    for (const dialog of chosenDialogs()) {
      const where = `${dialog.name} [${locale}]`;
      const context = await newContext(browser, locale, WIDTHS[0]);
      context.setDefaultTimeout(ACTION_TIMEOUT_MS);
      const page = await context.newPage();
      const errors = collectErrors(page);
      await answerEngineReads(page);
      try {
        await page.goto(`${BASE}/design-preview/${dialog.page}?state=active&locale=${locale}${dialog.query ?? ''}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
        if (dialog.tab) await locate(page, dialog.tab()).click();
        for (const step of [dialog.before?.(locale) ?? []].flat()) await locate(page, step).click();
        // a window may open from another one, which `before` opened (`over`): it takes its place, and Escape goes back to it (ADR-149)
        if (dialog.over) await answers(page, () => document.querySelector('[role="dialog"]') !== null);
        const under = await page.evaluate(() => document.querySelectorAll('[role="dialog"]').length);
        const trigger = locate(page, dialog.trigger(locale));
        // what focus returns to is held before the trigger opens anything: a window opened from another hides the one
        // under it, the trigger with it, so a visible match taken later is nothing, or another control with that name
        const owner = dialog.returnsTo ? locate(page, dialog.returnsTo(locale)) : trigger;
        const handle = await owner.elementHandle();
        if (dialog.files) {
          const [chooser] = await Promise.all([page.waitForEvent('filechooser'), trigger.click()]);
          await chooser.setFiles(await dialog.files());
        } else await trigger.click();
        // inside the dialog on top: the last one portalled to the end of <body>
        const focusedInside = await answers(page, (n) => {
          const open = document.querySelectorAll('[role="dialog"]');
          return open.length > n && Boolean(open[open.length - 1]?.contains(document.activeElement));
        }, under);
        if (!focusedInside) failures.push(`${where}: focus is not inside the dialog after it opened — it is on ${await focusNow(page)}`);
        for (const control of dialog.inside?.(locale) ?? []) await pressControl(page, control);
        await settle(page);
        for (const finding of [...(await axeFindings(page, [], true)), ...(await strandedGlass(page)), ...(await fadingGlass(page))]) failures.push(`${where}, open: ${finding}`);
        const escaped = await tabEscapes(page);
        if (escaped) failures.push(`${where}, open: ${escaped}`);
        await page.keyboard.press('Escape');
        const closed = await answers(page, (n) => document.querySelectorAll('[role="dialog"]').length === n, under);
        if (!closed) failures.push(`${where}: Escape did not close it`);
        const returned = handle ? await answers(page, (el) => document.activeElement === el, handle) : false;
        if (closed && !returned) failures.push(`${where}: focus did not come back to what opened it — it is on ${await focusNow(page)}`);
        for (const error of errors) failures.push(`${where}: ${error}`);
      } catch (error) {
        failures.push(`${where}: ${String(error).split('\n')[0]}`);
      } finally {
        count += 1;
        await context.close();
      }
    }
  }
  // a run narrowed to some dialogs by name asked for those alone
  for (const locale of DIALOG_WORDS ? [] : LOCALES) {
    const where = `the tour of a first visit [${locale}]`;
    const context = await newContext(browser, locale, WIDTHS[0]);
    context.setDefaultTimeout(ACTION_TIMEOUT_MS);
    try {
      for (const finding of await firstTourFindings(await context.newPage(), locale)) failures.push(`${where}: ${finding}`);
    } catch (error) {
      failures.push(`${where}: ${firstLine(error)}`);
    } finally {
      count += 1;
      await context.close();
    }
  }
  return { name: 'dialogs', count, failures };
}

/** Each menu button by keyboard, in both languages. @param {import('playwright-core').Browser} browser */
async function checkMenus(browser) {
  /** @type {string[]} */
  const failures = [];
  let count = 0;
  for (const locale of LOCALES) {
    for (const menu of MENUS) {
      const where = `${menu.name} [${locale}]`;
      const context = await newContext(browser, locale, WIDTHS[0]);
      const page = await context.newPage();
      const errors = collectErrors(page);
      try {
        await page.goto(`${BASE}/design-preview/overview?state=active&locale=${locale}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
        const trigger = menu.find(page, locale);
        await trigger.focus();
        await page.keyboard.press('Enter');
        const onFirst = await answers(page, (items) => document.activeElement === document.querySelector('[role="menu"]')?.querySelector(items), MENU_ITEM);
        if (!onFirst) failures.push(`${where}: Enter did not put focus on the first item — it is on ${await focusNow(page)}`);
        await settle(page);
        for (const finding of [...(await axeFindings(page, OPEN_MENU_SKIPS)), ...(await strandedGlass(page)), ...(await fadingGlass(page))]) failures.push(`${where}, open: ${finding}`);
        await page.keyboard.press('ArrowUp');
        const onLast = await answers(page, (items) => {
          const all = document.querySelector('[role="menu"]')?.querySelectorAll(items) ?? [];
          return all.length > 0 && document.activeElement === all[all.length - 1];
        }, MENU_ITEM);
        if (!onLast) failures.push(`${where}: ArrowUp from the first item did not wrap to the last`);
        await page.keyboard.press('Escape');
        const handle = await trigger.elementHandle();
        const back = handle ? await answers(page, (el) => !document.querySelector('[role="menu"]') && document.activeElement === el, handle) : false;
        if (!back) failures.push(`${where}: Escape did not close it with focus on its button — focus is on ${await focusNow(page)}`);
        for (const error of errors) failures.push(`${where}: ${error}`);
      } catch (error) {
        failures.push(`${where}: ${String(error).split('\n')[0]}`);
      } finally {
        count += 1;
        await context.close();
      }
    }
    count += 1;
    for (const failure of await checkAccountPanel(browser, locale)) failures.push(failure);
  }
  return { name: 'menus', count, failures };
}

/** The account panel's pages, by keyboard (`ACCOUNT_PANEL`). @param {import('playwright-core').Browser} browser @param {'en' | 'ar'} locale */
async function checkAccountPanel(browser, locale) {
  /** @type {string[]} */
  const failures = [];
  const where = `${ACCOUNT_PANEL.name} [${locale}]`;
  const context = await newContext(browser, locale, WIDTHS[0]);
  const page = await context.newPage();
  const errors = collectErrors(page);
  const PANEL = '[role="dialog"]';
  try {
    await page.goto(`${BASE}/design-preview/overview?state=active&locale=${locale}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
    const trigger = ACCOUNT_PANEL.find(page, locale);
    await trigger.focus();
    await page.keyboard.press('Enter');
    const onFirst = await answers(page, (panel) => {
      const root = document.querySelector(panel);
      return root !== null && root.contains(document.activeElement) && document.activeElement?.getAttribute('data-row') === 'profile';
    }, PANEL);
    if (!onFirst) failures.push(`${where}: Enter did not put focus on its first row — it is on ${await focusNow(page)}`);
    await settle(page);
    for (const finding of [...(await axeFindings(page, OPEN_MENU_SKIPS)), ...(await strandedGlass(page)), ...(await fadingGlass(page))]) failures.push(`${where}, open: ${finding}`);
    await page.locator(`${PANEL} [data-row="language"]`).focus();
    await page.keyboard.press('Enter');
    const back = label(locale, 'action.back');
    const onBack = await answers(page, (word) => (document.activeElement?.getAttribute('aria-label') ?? '').startsWith(word), back);
    if (!onBack) failures.push(`${where}: a row that opens a page did not put focus on Back — it is on ${await focusNow(page)}`);
    await settle(page);
    for (const finding of await axeFindings(page, OPEN_MENU_SKIPS)) failures.push(`${where}, on a page: ${finding}`);
    await page.keyboard.press('Escape');
    const onOpener = await answers(page, () => document.activeElement?.getAttribute('data-row') === 'language' && document.activeElement.closest('[inert]') === null);
    if (!onOpener) failures.push(`${where}: Escape on a page did not go back to the row that opened it — focus is on ${await focusNow(page)}`);
    await page.keyboard.press('Escape');
    const handle = await trigger.elementHandle();
    const closed = handle ? await answers(page, (el) => !document.querySelector('[role="dialog"]') && document.activeElement === el, handle) : false;
    if (!closed) failures.push(`${where}: Escape did not close it with focus on its button — focus is on ${await focusNow(page)}`);
    for (const error of errors) failures.push(`${where}: ${error}`);
  } catch (error) {
    failures.push(`${where}: ${String(error).split('\n')[0]}`);
  } finally {
    await context.close();
  }
  return failures;
}

/** @param {import('playwright-core').Browser} browser */
async function checkSheets(browser) {
  /** @type {string[]} */
  const failures = [];
  let count = 0;
  for (const locale of LOCALES) {
    for (const sheet of SHEETS) {
      const where = `${sheet.name} [${locale}]`;
      const context = await newContext(browser, locale, SHEET_WIDTH);
      const page = await context.newPage();
      const errors = collectErrors(page);
      try {
        await page.goto(`${BASE}${sheet.path(locale)}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
        const trigger = page.locator(`button[aria-expanded][aria-label="${label(locale, 'a11y.menu')}"]`).filter({ visible: true }).first();
        const handle = await trigger.elementHandle();
        if (!handle) throw new Error('its button is not on the page');
        await trigger.focus();
        await page.keyboard.press('Enter');
        const inside = await answers(page, (el) => {
          const id = el.getAttribute('aria-controls');
          const panel = id ? document.getElementById(id) : null;
          return Boolean(panel && panel !== document.activeElement && panel.contains(document.activeElement));
        }, handle);
        if (!inside) failures.push(`${where}: Enter opened it, but focus is on ${await focusNow(page)}, not inside it`);
        await settle(page);
        for (const finding of [...(await axeFindings(page)), ...(await strandedGlass(page)), ...(await fadingGlass(page))]) failures.push(`${where}, open: ${finding}`);
        await page.keyboard.press('Escape');
        const back = await answers(page, (el) => el.getAttribute('aria-expanded') === 'false' && document.activeElement === el, handle);
        if (!back) failures.push(`${where}: Escape did not close it with focus on its button — focus is on ${await focusNow(page)}`);
        for (const error of errors) failures.push(`${where}: ${error}`);
      } catch (error) {
        failures.push(`${where}: ${String(error).split('\n')[0]}`);
      } finally {
        count += 1;
        await context.close();
      }
    }
  }
  return { name: 'sheets', count, failures };
}

/** How long a press or a change of page may take while an engine says nothing: well past a slow runner, well under the ten seconds an engine is given. */
const HELD_MS = 5_000;

/**
 * A customer's engine that says nothing holds nothing else of the page (ISSUES `W-273`, ADR-169): with a connection's
 * workflows still being read, a press reaches the server and another page comes. Two things held them: Next's one line
 * of server actions, and React, which shows no other transition until an async one has ended. A read whose request is
 * lost says so in its own panel, with the page around it. A form that waits on the engine holds nothing either. One
 * language: nothing here is about words.
 *
 * @param {import('playwright-core').Browser} browser
 */
async function checkWaits(browser) {
  /** @type {string[]} */
  const failures = [];
  const page = await (await newContext(browser, 'en', WIDTHS[0])).newPage();
  const openList = async () => {
    await page.goto(`${BASE}/design-preview/engines?state=active&locale=en`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
    const asked = page.waitForRequest(ENGINE_LIST_URL, { timeout: ACTION_TIMEOUT_MS });
    await page.locator('button[aria-controls^="engine-workflows-"]').first().click();
    await asked;
  };
  /** @param {string} what @param {Promise<unknown>} arrives */
  const inTime = async (what, arrives) => {
    if (!(await arrives.then(() => true, () => false))) failures.push(`with an engine that says nothing, ${what} did not come within ${HELD_MS / 1000}s`);
  };
  // the preview's rail leads out of it, so the app's own router is asked for another of its pages
  const leave = async (/** @type {string} */ what) => {
    await page.evaluate(() => /** @type {any} */ (window).next.router.push('/design-preview/servers?state=active&locale=en'));
    await inTime(what, page.waitForURL('**/design-preview/servers**', { timeout: HELD_MS }));
  };
  try {
    await page.route(ENGINE_LIST_URL, () => undefined);
    await openList();
    const pressed = page.waitForResponse((response) => isServerAction(response.request()), { timeout: HELD_MS });
    await page.getByRole('button', { name: label('en', 'action.test') }).first().click();
    await inTime('the answer to a press', pressed);
    await leave('another page');

    for (const form of FORMS.filter((one) => one.asksEngine)) {
      await openForm(page, form);
      await page.route('**', (route) => (isServerAction(route.request()) ? undefined : route.fallback()));
      const sent = page.waitForRequest(isServerAction, { timeout: ACTION_TIMEOUT_MS });
      await submitOf(page, form).click();
      await sent;
      await leave(`another page behind “${form.name}”`);
      await page.unroute('**');
      if (!(await lateAnswerKeepsWindow(page, form))) failures.push(`“${form.name}”: a good answer that came after its window was closed closed the one opened since`);
    }

    await page.unroute(ENGINE_LIST_URL);
    await page.route(ENGINE_LIST_URL, (route) => route.abort());
    await openList();
    const said = await answers(page, (words) => document.querySelector('section[id^="engine-workflows-"]')?.textContent?.includes(words) ?? false, label('en', 'err.unexpected'));
    if (!said) failures.push('a read whose request was lost does not say so in its own panel');
  } catch (error) {
    failures.push(String(error).split('\n')[0]);
  } finally {
    await page.context().close();
  }
  return { name: 'waits', count: 3 + 2 * FORMS.filter((one) => one.asksEngine).length, failures };
}

/**
 * Every form a person types into, with what is typed: words its own rules take, so the press reaches the server. The
 * preview has nobody signed in and no database behind it (`databaseFetch` lets nothing out of it, `BUG-98`), so each
 * is refused.
 *
 * @type {readonly { name: string, path: string, opener?: string, typed: Readonly<Record<string, string>>, tick?: string, asksEngine?: true }[]}
 */
const FORMS = [
  { name: 'sign in', path: '/login', typed: { email: 'someone@example.com', password: 'a long passphrase' } },
  { name: 'sign up', path: '/signup', typed: { name: 'Some One', email: 'someone@example.com', password: 'a long passphrase' }, tick: 'terms' },
  { name: 'a forgotten password', path: '/forgot', typed: { email: 'someone@example.com' } },
  { name: 'a new password', path: previewOf('password'), typed: { password: 'a long passphrase', confirm: 'a long passphrase' } },
  { name: 'the account', path: previewOf('account'), typed: { handle: 'some_one', avatarUrl: 'https://example.com/me.png' } },
  { name: 'the organization', path: previewOf('settings'), typed: { name: 'Some Name', slug: 'some-name' } },
  { name: 'an invitation, on Team', path: previewOf('team'), typed: { email: 'someone@example.com' } },
  { name: 'connect an engine', path: previewOf('engines'), opener: 'action.connectEngine', typed: { label: 'Mine', base_url: 'https://n8n.example.com', api_key: 'typed' }, asksEngine: true },
  { name: 'replace key', path: previewOf('engines'), opener: 'eng.key.replace', typed: { api_key: 'typed' }, asksEngine: true },
];

function previewOf(/** @type {string} */ page) {
  return `/design-preview/${page}?state=active&locale=en`;
}

/** Whether the request is a press on one of the page's server actions. @param {import('playwright-core').Request} request */
function isServerAction(request) {
  return request.headers()['next-action'] !== undefined;
}

/** The form that holds the first of what is typed. @param {import('playwright-core').Page} page @param {(typeof FORMS)[number]} form */
function formOf(page, form) {
  return page.locator('form').filter({ has: page.locator(`input[name="${Object.keys(form.typed)[0]}"]`) });
}

/** @param {import('playwright-core').Page} page @param {(typeof FORMS)[number]} form */
function submitOf(page, form) {
  return formOf(page, form).locator('button[type="submit"]');
}

/**
 * Whether a window opened after the one that asked was closed is still open once that first ask is answered well. The
 * preview's server refuses everything, so its refusal is held back, and handed on as a success.
 *
 * @param {import('playwright-core').Page} page
 * @param {(typeof FORMS)[number]} form
 */
async function lateAnswerKeepsWindow(page, form) {
  const REFUSED = '"ok":false';
  let refused = false;
  /** @type {() => void} */
  let release = () => undefined;
  const closedMeanwhile = new Promise((resolve) => {
    release = () => resolve(undefined);
  });
  await openForm(page, form);
  await page.route('**', async (route) => {
    if (!isServerAction(route.request())) return route.fallback();
    const refusal = await route.fetch();
    const said = await refusal.text();
    refused = said.includes(REFUSED);
    await closedMeanwhile;
    return route.fulfill({ response: refusal, body: said.replace(REFUSED, '"ok":true') });
  });
  await submitOf(page, form).click();
  await page.keyboard.press('Escape');
  await formOf(page, form).waitFor({ state: 'detached', timeout: ACTION_TIMEOUT_MS });
  await page.getByRole('button', { name: label('en', form.opener ?? ''), exact: true }).first().click();
  await formOf(page, form).waitFor({ timeout: ACTION_TIMEOUT_MS });
  const answer = page.waitForResponse((response) => isServerAction(response.request()), { timeout: ACTION_TIMEOUT_MS });
  release();
  await answer;
  await settle(page);
  await page.unroute('**');
  if (!refused) throw new Error(`“${form.name}”: the preview's server no longer refuses it, so its answer cannot be handed on as a success`);
  return formOf(page, form).isVisible();
}

/** Opens the form and types into it. @param {import('playwright-core').Page} page @param {(typeof FORMS)[number]} form */
async function openForm(page, form) {
  await page.goto(`${BASE}${form.path}`, { waitUntil: 'networkidle', timeout: NAVIGATION_TIMEOUT_MS });
  if (form.opener) await page.getByRole('button', { name: label('en', form.opener), exact: true }).first().click();
  for (const [name, text] of Object.entries(form.typed)) await formOf(page, form).locator(`input[name="${name}"]`).fill(text);
  if (form.tick) await formOf(page, form).locator(`input[name="${form.tick}"]`).check();
}

/**
 * What a person typed is still there once the server has refused it (ISSUES `BUG-76`): React empties a form whose
 * action has settled, whatever it answered, so one wrong letter in a password cost the e-mail too. One language:
 * nothing here is about words.
 *
 * @param {import('playwright-core').Browser} browser
 */
async function checkForms(browser) {
  /** @type {string[]} */
  const failures = [];
  for (const form of FORMS) {
    const context = await newContext(browser, 'en', WIDTHS[0]);
    context.setDefaultTimeout(ACTION_TIMEOUT_MS);
    const page = await context.newPage();
    try {
      await openForm(page, form);
      const refused = page.waitForResponse((response) => isServerAction(response.request()), { timeout: NAVIGATION_TIMEOUT_MS });
      await submitOf(page, form).click();
      await refused;
      // the button is at work until React has settled the press, and with it whatever it does to the form
      const settled = await answers(page, (button) => button?.disabled === false, await submitOf(page, form).elementHandle());
      if (!settled) failures.push(`${form.name}: its button is still at work after the server answered`);
      await settle(page);
      if ((await formOf(page, form).getAttribute('data-done')) === 'true') {
        failures.push(`${form.name}: the server took it, so it reached something real behind the preview`);
        continue;
      }
      for (const [name, text] of Object.entries(form.typed)) {
        const held = await formOf(page, form).locator(`input[name="${name}"]`).inputValue();
        if (held !== text) failures.push(`${form.name}: refused by the server, and “${name}” no longer holds what was typed`);
      }
      if (form.tick && !(await formOf(page, form).locator(`input[name="${form.tick}"]`).isChecked())) failures.push(`${form.name}: refused by the server, and “${form.tick}” is no longer ticked`);
    } catch (error) {
      failures.push(`${form.name}: ${String(error).split('\n')[0]}`);
    } finally {
      await context.close();
    }
  }
  return { name: 'forms', count: FORMS.length, failures };
}

/** A tab left open over a release (`ui-check-old-tab.mjs`), at a desktop's width and a phone's. @param {import('playwright-core').Browser} browser */
async function checkOldTab(browser) {
  /** @type {string[]} */
  const failures = [];
  const widths = [WIDTHS[0], SHEET_WIDTH];
  const look = async (/** @type {import('playwright-core').Page} */ page) => {
    await settle(page);
    return [...(await axeFindings(page)), ...(await overflow(page))];
  };
  for (const locale of LOCALES) {
    for (const width of widths) {
      const where = `an old tab [${locale} ${width}]`;
      const context = await newContext(browser, locale, width);
      try {
        const words = (/** @type {string} */ key) => label(locale, key);
        for (const finding of await oldTabFindings(context, { base: BASE, locale, timeout: NAVIGATION_TIMEOUT_MS, words, look })) failures.push(`${where}: ${finding}`);
      } catch (error) {
        failures.push(`${where}: ${String(error).split('\n')[0]}`);
      } finally {
        await context.close();
      }
    }
  }
  return { name: 'oldtab', count: LOCALES.length * widths.length, failures };
}

// ── run ─────────────────────────────────────────────────────────────────────

/** Longest first (pages about 990 s on a runner, contrast 730, dialogs 475, motion about 250 on the owner's PC, the rest under 110), so the lanes end together. */
const GROUPS = {
  pages: checkPages,
  contrast: checkContrast,
  dialogs: checkDialogs,
  motion: checkMotion,
  wide: checkWide,
  menus: checkMenus,
  sheets: checkSheets,
  waits: checkWaits,
  forms: checkForms,
  oldtab: checkOldTab,
};

/**
 * On GitHub's runners every group's findings are repeated as a job annotation.
 * The step's log is out of reach from the sandbox this repository is kept from
 * (its proxy denies the Actions log store, ISSUES §3), while annotations come
 * through the ordinary REST API: without them a failed Deploy says only "exit
 * code 1" (run 40276638631).
 */
const ON_GITHUB = process.env.GITHUB_ACTIONS === 'true';
/** About what an annotation shows; the rest of a long list is counted, never cut mid-line. */
const ANNOTATION_CHARS = 3_500;

/** A workflow command's value, escaped the way the runner reads it back (a property also escapes `:` and `,`). */
function escapeCommand(/** @type {string} */ text, property = false) {
  const escaped = text.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A');
  return property ? escaped.replace(/:/g, '%3A').replace(/,/g, '%2C') : escaped;
}

/** @param {'error' | 'warning' | 'notice'} level @param {string} title @param {string[]} lines */
function annotate(level, title, lines) {
  if (!ON_GITHUB || lines.length === 0) return;
  /** @type {string[]} */
  const shown = [];
  let length = 0;
  for (const line of lines) {
    if (length + line.length + 1 > ANNOTATION_CHARS) break;
    shown.push(line);
    length += line.length + 1;
  }
  if (shown.length === 0) shown.push(lines[0].slice(0, ANNOTATION_CHARS));
  if (shown.length < lines.length) shown.push(`and ${lines.length - shown.length} more (${lines.length} in all)`);
  console.log(`::${level} title=${escapeCommand(title, true)}::${escapeCommand(shown.join('\n'))}`);
}

/**
 * A build made without Supabase settings answers the preview's own server actions with a 500, and the pages
 * group then reports one at every width of the workflows page: sixteen findings that say nothing of the
 * product, met twice (ISSUES ME-95, ME-111). The app says of itself whether it has them (`/api/health`), so the
 * pages group asks before it looks at a page. An app that does not answer the question is measured as it is.
 *
 * @returns {Promise<string | null>} why the pages group will not run on this build, or null when it will
 */
async function buildWithoutSettings() {
  const health = await fetch(`${BASE}/api/health`, { signal: AbortSignal.timeout(NAVIGATION_TIMEOUT_MS) })
    .then((response) => response.json())
    .catch(() => null);
  if (health?.supabaseConfigured !== false) return null;
  return (
    `The app at ${BASE} was built without Supabase settings, so its preview pages get a 500 from their own server. ` +
    'Build it with the two placeholders .github/workflows/ui.yml sets (NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY), then start it again.'
  );
}

async function main() {
  const asked = chosenFrom('UI_CHECK_ONLY', ONLY, Object.keys(GROUPS));
  const chosen = Object.entries(GROUPS).filter(([name]) => asked.includes(name));
  // words that name no dialog are said before a browser starts
  chosenDialogs();
  if (process.env.UI_CHECK_PLAN === '1') {
    for (const name of asked) for (const locale of LOCALES) console.log(`${name} ${locale}`);
    return;
  }
  const refused = chosen.some(([name]) => name === 'pages') ? await buildWithoutSettings() : null;
  if (refused) {
    // said and counted as a failure, not thrown: nothing was measured, and there is no stack worth reading
    console.error(`✘ ${refused}`);
    annotate('error', 'UI check stopped', [refused]);
    process.exitCode = 1;
    return;
  }
  const browser = await launch();
  let failed = 0;
  /** @type {string[]} */
  const summary = [];
  const queue = [...chosen];
  // Each lane takes the next group when its own ends; a group's lines are printed whole, when it ends.
  const lane = async () => {
    for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
      const started = Date.now();
      // a group that tries no page twice (`lookAt`) hands back no `retried`
      const { name, count, failures, retried = [] } = await next[1](browser);
      const seconds = ((Date.now() - started) / 1000).toFixed(0);
      const again = retried.length > 0 ? `, ${retried.length} tried again` : '';
      const line = `${failures.length === 0 ? '✔' : '✘'} ${name} [${LOCALES.join(' ')}]: ${count} checked in ${seconds}s, ${failures.length} finding(s)${again}`;
      console.log([line, ...failures.map((failure) => `    ${failure}`), ...retried.map((why) => `    ↻ tried again after: ${why}`)].join('\n'));
      annotate('error', `UI check · ${name}`, failures);
      // a look that threw once is no finding, and still said: a page that stalls every run is a page to look at
      annotate('warning', `UI check · ${name} · tried again`, retried);
      summary.push(line);
      failed += failures.length;
    }
  };
  /** @type {PromiseSettledResult<void>[]} */
  let lanes;
  try {
    // settled, not raced: a group that throws leaves the other lane to finish and print before the browser closes
    lanes = await Promise.allSettled(Array.from({ length: Math.min(LANES, chosen.length) }, lane));
  } finally {
    await browser.close();
  }
  annotate('notice', 'UI check', summary);
  const stopped = lanes.find((result) => result.status === 'rejected');
  if (stopped) throw stopped.reason;
  if (failed > 0) process.exitCode = 1;
}

try {
  await main();
} catch (error) {
  annotate('error', 'UI check stopped', String(error instanceof Error ? (error.stack ?? error.message) : error).split('\n').slice(0, 8));
  throw error;
}
