/**
 * The Worker secrets Snapchat's sign-in is set up with (ADR-119), named once: the OAuth app created from Snap's Ads
 * Manager ("Business Details"), its client id allowlisted for the Public Profile API by Snap (ISSUES `INF-24`).
 */
export const SNAPCHAT_REQUIRED_NAMES = ['SNAPCHAT_CLIENT_ID', 'SNAPCHAT_CLIENT_SECRET'] as const;
