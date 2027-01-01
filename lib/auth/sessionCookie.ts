/**
 * The browser holds a login (the Supabase cookie, `sb-…`). It says nothing about
 * whether the login is still valid: only the server and `getSession` know that.
 */
export const hasSessionCookie = () => document.cookie.split(';').some((cookie) => cookie.trim().startsWith('sb-'));
