/**
 * The browser's error reporting starts here, before the page is interactive (ADR-130). The root layout writes the
 * deployment's settings into a meta tag; a page without the tag (a deployment with no DSN) loads nothing of the SDK.
 */
import { startClientReporting } from '@/lib/observability/client'
import { browserReportingOptions, ERROR_REPORTING_META } from '@/lib/observability/error-reporting'

const settings = document.querySelector<HTMLMetaElement>(`meta[name="${ERROR_REPORTING_META}"]`)
const options = browserReportingOptions({
  dsn: settings?.content,
  environment: settings?.dataset.environment,
  release: settings?.dataset.release,
})
if (options) startClientReporting(options)
