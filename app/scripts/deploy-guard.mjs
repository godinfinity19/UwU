#!/usr/bin/env node
/**
 * Stands in front of `npm run cf:deploy`, which publishes PRODUCTION.
 *
 * Production is published by the Deploy workflow on GitHub, from a commit on
 * `main`, at the owner's word (ADR-059, ADR-095). The same command typed on a
 * computer publishes whatever is on its disk, committed or not, to the site
 * the public uses, and since the development environment exists (ADR-101) a
 * development deploy is one word away from it. So off a GitHub runner the
 * command stops here and says which one was meant.
 */
import { mayPublishProduction } from './environments.mjs'

if (!mayPublishProduction(process.env)) {
  console.error(
    [
      '',
      'cf:deploy stopped: this command publishes PRODUCTION, and only the Deploy workflow on GitHub runs it.',
      '  The development environment:  npm run cf:deploy:dev',
      '  Production:                   the Deploy workflow, on main, at the owner\'s word (.github/workflows/deploy.yml)',
      '',
    ].join('\n'),
  )
  process.exit(1)
}
