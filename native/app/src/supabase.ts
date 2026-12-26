// Supabase client for the native spike (#1818), per the official React Native
// setup: AsyncStorage as session store, auto-refresh tied to AppState.
// detectSessionInUrl must be off — there is no URL to detect in an app.
import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';
import { AppState } from 'react-native';
// Same generated schema the web app uses (#1823) — type-only, so nothing from
// the web graph ends up in the bundle. It is what types the RPC arguments and
// the row that comes back from `upsert_score_if_newer`.
import type { Database } from '../../../lib/database.types';
import { markSignInNotRenewed } from './data/signInRenewal';
import { timedFetch } from './data/timedFetch';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

if (!url || !anonKey) {
  throw new Error(
    'Mangler EXPO_PUBLIC_SUPABASE_URL/_ANON_KEY — kopier staging-verdiene inn i native/app/.env.local (se docs/native/app-spike.md).'
  );
}

const notRenewed = () => new TypeError('Network request failed (sign-in not renewed)');

/**
 * #3044: a database request always carries the player's own sign-in. Without a
 * renewed sign-in the library sends the public key instead, and the answer to
 * that is not an answer about the player. Such a request is refused here, in the
 * one place every PostgREST and RPC call goes through, and reads as a request
 * that never reached the server: the queue waits, and what is stored stays.
 *
 * A renewal the server asks us to wait with (429) reads the same way: the library
 * tries again and keeps the sign-in on the phone.
 */
const playerFetch: typeof fetch = (input, init) => {
  const target = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (target.includes('/rest/v1/')) {
    const bearer = new Headers(init?.headers).get('Authorization');
    if (!bearer || bearer === `Bearer ${anonKey}`) {
      markSignInNotRenewed();
      return Promise.reject(notRenewed());
    }
  }
  const answer = timedFetch(input, init);
  if (!target.includes('/auth/v1/token?grant_type=refresh_token')) return answer;
  return answer.then((response) => {
    if (response.status === 429) throw notRenewed();
    return response;
  });
};

export const supabase = createClient<Database>(url, anonKey, {
  auth: {
    storage: AsyncStorage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
  // #1954 D2: ett tak for hvert kall (PostgREST, RPC og auth). Uten det kunne
  // en forespørsel på svak dekning henge for alltid. Se `data/timedFetch.ts`.
  global: { fetch: playerFetch },
});

/**
 * Who is logged in on THIS device (#1368) — mirror of `lib/sync/currentUser.ts`.
 *
 * Every path that may overwrite a local number needs it, and a sync path must
 * never break on the lookup, so any failure returns null and `conflictRecordFor`
 * falls back to its pre-#1368 proxy. Null means «cannot send as the player now»:
 * `getSession` answers offline only while the sign-in is still valid (#3044).
 */
export async function currentDeviceUserId(): Promise<string | null> {
  try {
    const { data } = await supabase.auth.getSession();
    if (data.session?.user.id) return data.session.user.id;
  } catch {
    // Reads as no player, below.
  }
  // A screen that got no player reads again when the sign-in is renewed (#3044).
  markSignInNotRenewed();
  return null;
}

AppState.addEventListener('change', (state) => {
  if (state === 'active') {
    supabase.auth.startAutoRefresh();
  } else {
    supabase.auth.stopAutoRefresh();
  }
});
