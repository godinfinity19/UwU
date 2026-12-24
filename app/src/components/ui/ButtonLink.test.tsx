import type { AnchorHTMLAttributes } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

import { ButtonLink } from './Button';

/** The router's link draws a mark here, so a test can tell it from a plain one: both leave an `<a>` in the page. */
vi.mock('next/link', () => ({
  default: (props: AnchorHTMLAttributes<HTMLAnchorElement>) => <a data-router="" {...props} />,
}));

const tag = (html: string): string => html.match(/<a[^>]*>/)?.[0] ?? '';

describe('ButtonLink', () => {
  it('hands a page of its own host to the router, which fetches it ahead', () => {
    expect(tag(renderToStaticMarkup(<ButtonLink href="/billing">Billing</ButtonLink>))).toContain('data-router');
  });

  it('leaves a page of the other host to the browser: the router would fetch it, and the policy refuses that', () => {
    const html = tag(renderToStaticMarkup(<ButtonLink href="/contact" otherHost>Contact</ButtonLink>));

    expect(html).not.toContain('data-router');
    expect(html).toContain('href="/contact"');
  });

  it('draws the same capsule either way', () => {
    const drawn = (otherHost: boolean): string | undefined =>
      renderToStaticMarkup(<ButtonLink href="/contact" variant="solid" iconAfter="arrow-right" otherHost={otherHost}>Contact</ButtonLink>).match(/class="([^"]*)"/)?.[1];

    expect(drawn(true)).toBe(drawn(false));
  });
});
