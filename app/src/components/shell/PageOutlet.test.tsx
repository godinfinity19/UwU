import { describe, expect, it } from 'vitest';

import { hydrate, late } from '@/test/hydration-host';

import { PageOutlet } from './PageOutlet';

const HEADING = <h1 />;

describe('a page whose script comes late, in a layout (W-309)', () => {
  it('is taken over where the server drew it, under a layout that runs in the browser', async () => {
    expect(await hydrate(<main><PageOutlet>{late(HEADING)}</PageOutlet></main>, 'main', 'h1')).toEqual([]);
  });

  it('is taken over where the server drew it, under a layout that ran on the server and sent only what it drew', async () => {
    expect(await hydrate(<main>{PageOutlet({ children: late(HEADING) })}</main>, 'main', 'h1')).toEqual([]);
  });

  /** Red once Next brings a React with react/react#35494: `PageOutlet` and the rule over the layouts can go then. */
  it('still needs the outlet: straight inside an element React loses its place and draws the page again', async () => {
    expect(await hydrate(<main>{late(HEADING)}</main>, 'main', 'h1')).toEqual([expect.stringContaining('server rendered HTML')]);
    expect(await hydrate(<main>{HEADING}</main>, 'main', 'h1')).toEqual([]);
  });
});
