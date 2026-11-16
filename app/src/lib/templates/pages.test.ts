import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { TEMPLATE_ORDER } from './catalog';
import { LONG_TO_SHORTS_PATH, WORKFLOW_PAGES, workflowPageOf } from './pages';

const DASHBOARD = fileURLToPath(new URL('../../app/(dashboard)', import.meta.url));

/** The folder a dashboard address is served from. */
const folderOf = (path: string): string => join(DASHBOARD, ...path.split('/').filter((part) => part !== ''));

describe('a workflow’s own page', () => {
  it('is a page in the tree for every address listed: a link from the list never lands on nothing', () => {
    for (const [id, path] of Object.entries(WORKFLOW_PAGES)) {
      expect(path, id).toMatch(/^\/workflows\/[a-z0-9-]+$/);
      expect(existsSync(join(folderOf(path), 'page.tsx')), `${id}: ${path}`).toBe(true);
    }
  });

  it('is answered for the workflows that have one, and null for the rest', () => {
    expect(workflowPageOf('content-repost')).toBe(LONG_TO_SHORTS_PATH);
    const without = TEMPLATE_ORDER.filter((id) => !(id in WORKFLOW_PAGES));
    expect(without.length).toBeGreaterThan(0);
    for (const id of without) expect(workflowPageOf(id)).toBeNull();
  });

  it('is where the page’s old address sends a kept link, with the run it asked to open', () => {
    const old = readFileSync(join(folderOf('/workflows/clips'), 'page.tsx'), 'utf8');
    expect(old).toContain('redirect(');
    expect(old).toContain('LONG_TO_SHORTS_PATH');
    expect(old).toContain('?run=');
  });
});
