import { redirect } from '@sveltejs/kit';

// The old dashboard was folded into the setup screen (account sheet).
export const GET = () => redirect(308, '/setup');
