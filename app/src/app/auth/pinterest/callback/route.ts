import { signInCallback } from '../../platform-callback';

/** Where Pinterest's dialog sends a person back after connecting a Pinterest account (ADR-121). */
export const dynamic = 'force-dynamic';

export const GET = signInCallback('pinterest');
