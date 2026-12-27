import 'server-only';
import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId, callerScopedClient } from '@/lib/api/appAuth';
import { getAdminClient } from '@/lib/supabase/admin';
import type { AwardMatchResult } from './awardMatch';
import type { CreateKnockoutResult } from './createKnockout';
import type { SetUpRound2Result } from './setUpRound2';

// What the routes under `app/api/sluttspill` share (#3199): who is asking, and
// the answer for a refusal. The words are fixed. An error from the database is
// logged and never sent.

type Refusal = Extract<CreateKnockoutResult | SetUpRound2Result | AwardMatchResult, { ok: false }>;

/** Every word a refusal can have. A new one stops tsc here. */
const STATUS: Record<Refusal['reason'], number> = {
  not_found: 404,
  not_organiser: 403,
  size_not_allowed: 409,
  other_setup: 409,
  player_twice: 409,
  player_not_allowed: 409,
  pick_another: 409,
  tee_off_in_past: 409,
  tee_unavailable: 409,
  only_guests: 409,
  blocked_word: 409,
  text_too_long: 409,
  round1_not_done: 409,
  round_exists: 409,
  ball_deleted: 409,
  changed: 409,
  not_started: 409,
  next_round_exists: 409,
  match_not_ready: 409,
  match_decided: 409,
  not_in_match: 409,
  write_failed: 500,
};

/** `{ error }`, and which players or balls it is about when the refusal says so. */
export function refused(refusal: Refusal): NextResponse {
  const { ok: _ok, reason, ...about } = refusal;
  return NextResponse.json({ error: reason, ...about }, { status: STATUS[reason] });
}

export const answerError = (error: string, status: number) => NextResponse.json({ error }, { status });

/** Runs `handle` for somebody who is signed in. Whatever it throws becomes `fallback`. */
export async function forUser(
  request: NextRequest,
  fallback: 'load_failed' | 'save_failed',
  handle: (userId: string) => Promise<NextResponse>,
): Promise<NextResponse> {
  try {
    const userId = await authenticatedUserId(request);
    if (!userId) return answerError('unauthorized', 401);
    return await handle(userId);
  } catch (error) {
    console.error(`[api/sluttspill] ${fallback}`, error);
    return answerError(fallback, 500);
  }
}

/** A client that reads as the one who asks. Throws without one, so nothing is read as somebody else. */
export function asCaller(request: NextRequest) {
  const caller = callerScopedClient(request);
  if (!caller) throw new Error('caller-scoped client unavailable');
  return caller;
}

/** Global admin. Throws when it cannot be read, so nobody is refused or let in by an error. */
export async function isGlobalAdmin(userId: string): Promise<boolean> {
  const { data, error } = await getAdminClient().from('users').select('is_admin').eq('id', userId).maybeSingle();
  if (error) throw new Error(`isGlobalAdmin: ${error.message}`);
  return data?.is_admin === true;
}
