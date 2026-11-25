/**
 * The Worker secrets Vimeo's sign-in is set up with (ADR-136), named once: the app's client identifier and client secret
 * from the developer site's "My Apps" (ISSUES `INF-33`, OWNER_TASKS د-٥٦).
 */
export const VIMEO_REQUIRED_NAMES = ['VIMEO_CLIENT_ID', 'VIMEO_CLIENT_SECRET'] as const;
