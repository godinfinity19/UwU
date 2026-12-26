import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { PrefsProvider } from '@/lib/prefs';

import DashboardError from './error';

const drawn = (locale: 'en' | 'ar'): string =>
  renderToStaticMarkup(
    <PrefsProvider initialLocale={locale}>
      <DashboardError error={new Error('the answer was lost')} reset={() => {}} />
    </PrefsProvider>,
  );

/** The page also stands where a button's request was lost, and that request may have reached us. */
describe('the dashboard error page', () => {
  it.each([
    ['en', 'nothing was changed', 'check that it was done'],
    ['ar', 'لم يتغيّر شيء', 'فتأكّد من أنه تمّ'],
  ] as const)('promises nothing about what a press did, and asks for a look first (%s)', (locale, promise, ask) => {
    const html = drawn(locale);
    expect(html).not.toContain(promise);
    expect(html).toContain(ask);
  });
});
