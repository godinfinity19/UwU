import { signInCallback } from '../../platform-callback';

/** Where TikTok sends a person back after they allowed the app to post to their account (ADR-118). */
export const dynamic = 'force-dynamic';

export const GET = signInCallback('tiktok');
