import type { ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { SpringSelect, type SpringOption } from './SpringSelect';

const OPTIONS: readonly SpringOption<'a' | 'b'>[] = [
  { value: 'a', label: 'Alpha' },
  { value: 'b', label: 'Beta' },
];

function markup(props: Partial<ComponentProps<typeof SpringSelect<'a' | 'b'>>> = {}): string {
  return renderToStaticMarkup(<SpringSelect options={OPTIONS} value="a" {...props} />);
}

/** the opening tag of the field itself */
const field = (html: string): string => html.match(/<button[^>]*>/)?.[0] ?? '';

/** the rows of the list, not the highlight behind them, which has a height of its own */
const rows = (html: string): string[] => html.match(/<li[^>]*>.*?<\/li>/g) ?? [];

/** the opening tag of the span that wraps exactly this content */
const spanAround = (html: string, content: string): string => html.match(new RegExp(`(<span[^>]*>)${content}</span>`))?.[1] ?? '';

describe('SpringSelect as every caller has it', () => {
  it('is a 38-high field over 40-high rows of one line each', () => {
    const html = markup();

    expect(field(html)).toContain('h-[38px]');
    expect(rows(html)).toHaveLength(2);
    for (const row of rows(html)) expect(row).toContain('height:40px');
    expect(rows(html)[0]).toContain('<span class="min-w-0 flex-1 truncate">Alpha</span>');
  });

  it('has no second, unseen copy of the chosen value', () => {
    expect(markup()).not.toContain('sr-only');
  });
});

describe('SpringSelect with tall rows', () => {
  const options: readonly SpringOption<'a' | 'b'>[] = [
    { value: 'a', label: 'Alpha', note: <em>badge</em> },
    { value: 'b', label: 'Beta' },
  ];

  it('gives every row the asked height, wraps its words and draws its note after them', () => {
    const html = markup({ options, rowHeight: 56, wrap: true });

    expect(rows(html)).toHaveLength(2);
    for (const row of rows(html)) expect(row).toContain('height:56px');
    expect(rows(html)[0]).toContain('<span class="min-w-0 flex-1 break-words leading-snug">Alpha</span><em>badge</em>');
  });

  it('sizes the list to those rows', () => {
    // two rows and the list's own padding above and below them
    expect(markup({ rowHeight: 56 })).toContain('style="height:124px;margin-top:8px;padding:6px"');
  });
});

describe('SpringSelect with a face of its own', () => {
  const face = { id: 'first', shown: <b>turning words</b>, sizers: [<b key="1">one</b>, <b key="2">two</b>] };

  it('still reports the chosen value, in words only a screen reader meets', () => {
    expect(markup({ face })).toContain('<span class="sr-only">Alpha</span>');
    expect(markup({ face, value: '', placeholder: 'Choose' })).toContain('<span class="sr-only">Choose</span>');
  });

  it('keeps the sizers unseen and unsaid', () => {
    const html = markup({ face });

    for (const sizer of ['<b>one</b>', '<b>two</b>']) {
      expect(spanAround(html, sizer)).toContain('class="invisible [grid-area:1/1]"');
      expect(spanAround(html, sizer)).toContain('aria-hidden="true"');
    }
  });

  it('keeps the shown face unsaid', () => {
    expect(spanAround(markup({ face }), '<b>turning words</b>')).toContain('aria-hidden="true"');
  });

  it('lets the field grow with what it shows', () => {
    const html = markup({ face });

    expect(field(html)).toContain('h-auto min-h-[38px] py-2');
    expect(field(html)).not.toContain(' h-[38px]');
  });

  it('keeps its own props off the button', () => {
    const html = markup({ face, rowHeight: 56, wrap: true, onOpen: () => {} });

    expect(field(html)).not.toMatch(/ (face|rowheight|wrap|onopen)=/i);
  });
});
