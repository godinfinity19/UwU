import { signInCallback } from '../../platform-callback';

/** Where Vimeo's dialog sends a person back after connecting a Vimeo account (ADR-136). */
export const dynamic = 'force-dynamic';

export const GET = signInCallback('vimeo');
