import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { getBrowserClient } from '@/lib/supabase/client';

/**
 * Who is logged in on THIS device (#1368) — needed by every path that has to
 * decide whether a number about to be overwritten was typed here.
 *
 * `getSession` reads local storage and resolves offline, which is exactly when
 * the sync queue fills up; `getUser` would round-trip to the server and fail
 * there. A sync path must never break on this lookup, so any failure returns
 * null and the caller falls back to the pre-#1368 proxy
 * (see `conflictRecordFor`).
 */
export async function currentDeviceUserId(): Promise<string | null> {
  return (await signedInUserId()) ?? null;
}

/**
 * The same question for the notices, which must tell «nobody» from «cannot say
 * now» (`undefined`). Without network an access token that has run out cannot be
 * refreshed: `getSession` tries for about 25 seconds and then answers without a
 * session, but the session is still stored and the player is still signed in.
 */
export async function signedInUserId(): Promise<string | null | undefined> {
  try {
    const { data, error } = await getBrowserClient().auth.getSession();
    if (data.session) return data.session.user.id;
    return isAuthRetryableFetchError(error) ? undefined : null;
  } catch {
    return undefined;
  }
}
