import { signInCallback } from '../../platform-callback';

/** Where Google sends a person back after they allowed the app to publish to their YouTube channel (ADR-118). */
export const dynamic = 'force-dynamic';

export const GET = signInCallback('youtube');
