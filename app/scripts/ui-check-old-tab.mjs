/**
 * ── A tab left open over a release (BUG-125) ─────────────────────────────────
 *
 * Every release renames the server's actions, so a page opened before one presses an action nobody knows: the server
 * answers 404 and React throws. On 2026-12-26 that stopped a sign-in on a screen of its own. Such a page opens itself
 * again, once, and says so; one that keeps failing ends on a screen with a button and never goes round.
 *
 * Looked at on the sign-in page, whose press a preview answers. The tab is made old by naming, in its own request, an
 * action no release has: what the server and the page do from there on is what they do on the day.
 */

const PATH = '/login?next=/runs';
/** An action id of the right shape that no build gives. */
const UNKNOWN_ACTION = `7f${'0'.repeat(40)}`;
/** Under this width the notice leaves its figure out (Tailwind's `sm`). */
const PHONE_BELOW_PX = 640;
/** Long enough for a page that goes round to be seen going round. */
const WATCH_MS = 4_000;
/** How long a page that keeps failing may take to stop on its screen. */
const STOP_MS = 15_000;

/**
 * @typedef {object} Tools what the gate lends (`ui-check.mjs`)
 * @property {string} base
 * @property {'en' | 'ar'} locale
 * @property {number} timeout how long a page may take to come
 * @property {(key: string) => string} words
 * @property {(page: import('playwright-core').Page) => Promise<string[]>} look the findings of a page at rest
 */

/** @param {import('playwright-core').BrowserContext} context @param {Tools} tools @returns {Promise<string[]>} */
export async function oldTabFindings(context, { base, locale, timeout, words, look }) {
  /** @type {string[]} */
  const findings = [];
  const page = await context.newPage();
  let isOld = true;
  let opened = 0;
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) opened += 1;
  });
  await page.route((url) => url.pathname === '/login', (route) => {
    const headers = route.request().headers();
    if (!isOld || headers['next-action'] === undefined) return route.fallback();
    return route.continue({ headers: { ...headers, 'next-action': UNKNOWN_ACTION } });
  });
  const notice = page.getByText(words('mascot.updated'));
  const screen = page.getByRole('heading', { name: words('err.stale.title') });
  const email = page.locator('input[name="email"]');
  const press = async () => {
    await email.fill('someone@example.com');
    await page.locator('input[name="password"]').fill('a long passphrase');
    await page.getByRole('button', { name: words('auth.login.submit'), exact: true }).click();
  };

  await page.goto(`${base}${PATH}`, { waitUntil: 'networkidle', timeout });
  await press();
  await notice.waitFor({ timeout });
  await email.waitFor({ timeout });
  if (opened !== 2) findings.push(`the page opened ${opened - 1} times by itself, not once`);
  const isPhone = (page.viewportSize()?.width ?? PHONE_BELOW_PX) < PHONE_BELOW_PX;
  if (isPhone && (await page.locator('aside uwu-status').isVisible())) findings.push('the notice stands over the form with its figure');
  if (page.url() !== `${base}${PATH}`) findings.push(`it came back at ${page.url()}, not where it was`);
  for (const finding of await look(page)) findings.push(`come back: ${finding}`);

  isOld = false;
  const answer = page.waitForResponse((response) => response.request().headers()['next-action'] !== undefined, { timeout });
  await press();
  if ((await answer).status() !== 200) findings.push('the page that came back does not reach the server either');

  isOld = true;
  await press();
  const hasStopped = await screen.waitFor({ timeout: STOP_MS }).then(() => true, () => false);
  if (!hasStopped) return [...findings, `a page that kept failing never stopped on its screen: opened ${opened} times`];
  await page.waitForTimeout(WATCH_MS);
  if ((await page.getByText(words('mascot.working')).count()) > 0) findings.push('the mascot says it is at work beside a page that failed');
  if (opened !== 2) findings.push(`a page that kept failing went round: opened ${opened} times`);
  if ((await page.locator('html').getAttribute('lang')) !== locale) findings.push('its screen is not in the language of the page');
  for (const finding of await look(page)) findings.push(`kept failing: ${finding}`);

  isOld = false;
  await page.getByRole('button', { name: words('action.reload') }).click();
  await email.waitFor({ timeout });
  if (await notice.isVisible()) findings.push('it says it came back by itself when the person brought it back');
  return findings;
}
