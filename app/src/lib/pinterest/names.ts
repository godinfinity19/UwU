/**
 * The Worker secrets Pinterest's sign-in is set up with (ADR-121), named once: the app's id and secret from the
 * developer site's "My apps" (ISSUES `INF-26`).
 */
export const PINTEREST_REQUIRED_NAMES = ['PINTEREST_APP_ID', 'PINTEREST_APP_SECRET'] as const;
