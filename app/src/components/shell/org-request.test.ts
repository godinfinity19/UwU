import { describe, expect, it } from 'vitest';

import { requestKeyFor } from './org-request';

const press = (name: string, slug = ''): FormData => {
  const form = new FormData();
  form.set('name', name);
  form.set('slug', slug);
  return form;
};

describe('the key a create-organization dialog sends with a press', () => {
  it('sends the key it sent for the same name and address again, so a press after a lost answer is that request', () => {
    const sent = new Map<string, string>();
    const first = requestKeyFor(sent, press('متجر هشام'));
    expect(requestKeyFor(sent, press('متجر هشام'))).toBe(first);
  });

  it('sends a new key for another name or another address', () => {
    const sent = new Map<string, string>();
    const keys = [press('Acme Studio'), press('Acme Renamed'), press('Acme Studio', 'acme-two')].map((form) =>
      requestKeyFor(sent, form),
    );
    expect(new Set(keys).size).toBe(3);
  });

  it('sends a request’s key again when the person comes back to what it asked', () => {
    const sent = new Map<string, string>();
    const first = requestKeyFor(sent, press('Acme Studio'));
    requestKeyFor(sent, press('Acme Renamed'));
    expect(requestKeyFor(sent, press('Acme Studio'))).toBe(first);
  });

  it('makes a key the server reads as a request key', () => {
    expect(requestKeyFor(new Map(), press('Acme'))).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});
