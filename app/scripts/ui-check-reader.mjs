/**
 * The clock the gate's browser keeps, which is never the server's: workerd and `next start` on a runner draw in UTC,
 * and this zone stands five and a half hours from it all year, so an hour and a minute both differ. A page that writes
 * a time by the machine's clock in a render is then another time here than there, and React throws the server's page
 * away (#418), which the pages group reports. A browser in the server's own zone never sees it (BUG-128: found only
 * because one sandbox happened to keep another clock).
 */
export const READER_ZONE = 'Asia/Kolkata';

/**
 * The one door a script of the gate opens a browser context through.
 * @param {Pick<import('playwright-core').Browser, 'newContext'>} browser
 * @param {import('playwright-core').BrowserContextOptions} options
 */
export function openContext(browser, options) {
  return browser.newContext({ ...options, timezoneId: READER_ZONE });
}
