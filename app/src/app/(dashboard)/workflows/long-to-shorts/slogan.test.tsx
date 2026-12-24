import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { MESSAGES } from '@/lib/messages';
import { PrefsProvider } from '@/lib/prefs';
import { PlatformTheme } from '@/components/platforms/PlatformTheme';

import { Slogan } from './slogan';

function markup(locale: 'en' | 'ar'): string {
  return renderToStaticMarkup(
    <PrefsProvider initialLocale={locale}>
      <PlatformTheme>
        <Slogan />
      </PlatformTheme>
    </PrefsProvider>,
  );
}

/** the opening tags of the two drawn layers, which share one grid cell: the sentence, then the slogan */
const layers = (html: string): string[] => html.match(/<span[^>]*\[grid-area:1\/1\][^>]*>/g) ?? [];

describe.each(['en', 'ar'] as const)('the header sentence as first drawn (%s)', (locale) => {
  const lede = MESSAGES[locale]['lts.lede'];

  it('says the sentence whole, once, and to a screen reader alone', () => {
    const html = markup(locale);

    expect(html).toContain(`<span class="sr-only">${lede}</span>`);
    expect(html.split(lede)).toHaveLength(2);
    expect(layers(html)).toHaveLength(2);
    for (const layer of layers(html)) expect(layer).toContain('aria-hidden="true"');
  });

  it('shows the sentence, with the slogan waiting unseen in its place', () => {
    const html = markup(locale);
    const [sentence, slogan] = layers(html);

    expect(html).toContain('data-slogan="sentence"');
    expect(html.match(/data-slogan-word/g)).toHaveLength(3);
    expect(sentence).not.toContain('invisible');
    expect(slogan).toContain('invisible');
  });
});
