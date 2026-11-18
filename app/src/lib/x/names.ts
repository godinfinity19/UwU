/**
 * The Worker secrets X's sign-in is set up with (ADR-120), named once: the OAuth 2.0 client of the app in X's
 * developer console, a confidential web app client (ISSUES `INF-25`).
 */
export const X_REQUIRED_NAMES = ['X_CLIENT_ID', 'X_CLIENT_SECRET'] as const;
