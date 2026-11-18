import { signInCallback } from '../../platform-callback';

/** Where Snap's dialog sends a person back after connecting a Snapchat public profile (ADR-119). */
export const dynamic = 'force-dynamic';

export const GET = signInCallback('snapchat');
