import { defineCloudflareConfig } from '@opennextjs/cloudflare'

import { withBackpressure } from './src/lib/net/stream-wrapper'

/**
 * OpenNext's Cloudflare defaults (no incremental cache: every page is rendered per request), with the default
 * server function answering through our copy of its wrapper, whose streamed bodies wait for the browser
 * instead of filling the isolate (`src/lib/net/stream-wrapper.ts`). The build and the deploy print
 * Cloudflare's configuration warning for that wrapper; `stream-wrapper.test.ts` runs the same check on the rest.
 */
export default withBackpressure(defineCloudflareConfig({}))
