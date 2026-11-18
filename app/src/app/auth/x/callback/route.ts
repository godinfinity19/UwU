import { signInCallback } from '../../platform-callback';

/** Where X's dialog sends a person back after connecting an X account (ADR-120). */
export const dynamic = 'force-dynamic';

export const GET = signInCallback('x');
