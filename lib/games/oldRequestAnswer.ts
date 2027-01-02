import type { Database } from '@/lib/database.types';
import type { SignupRefusal } from '@/lib/games/appRoundInviteView';
import { organiserSaidNo } from '@/lib/games/turnedDown';
import { getAdminClient } from '@/lib/supabase/admin';

type RequestRow = Database['public']['Tables']['game_registration_requests']['Row'];

const COLUMNS = 'game_id, user_id, status, decided_by_user_id, is_team_captain, team_request_id' as const;

export type OldRequest = Pick<
  RequestRow,
  'game_id' | 'user_id' | 'status' | 'decided_by_user_id' | 'is_team_captain' | 'team_request_id'
>;

/**
 * What a request the player already has in the game answers a new one (#3192):
 * - `request_rejected`: the organiser turned the player down.
 * - `organiser_must_add`: the way back goes through the organiser. A captain
 *   who withdrew their team (#2358, owner's choice), or a player with a yes who
 *   is no longer in the round.
 * - `waits`: the player has asked, or said yes to a team, and the organiser has
 *   not answered.
 * - `invited`: a captain has asked, and the player has not answered.
 * - `stands`: every other row, and one that is gone.
 */
export type OldRequestAnswer =
  | SignupRefusal
  | 'waits'
  | 'invited'
  | 'stands'
  | 'db_error';

/** The rule's one home, for the team signup and the solo request. Only reads. */
export async function oldRequestAnswer(row: OldRequest, logPrefix: string): Promise<OldRequestAnswer> {
  if (organiserSaidNo(row)) return 'request_rejected';
  if (row.status === 'withdrawn' && row.is_team_captain) return 'organiser_must_add';
  if (row.status === 'pending') return row.team_request_id ? 'invited' : 'waits';
  if (row.status !== 'approved') return 'stands';

  const admin = getAdminClient();
  const { data: seat, error: seatError } = await admin
    .from('game_players')
    .select('user_id')
    .eq('game_id', row.game_id)
    .eq('user_id', row.user_id)
    .maybeSingle();
  if (seatError) {
    console.error(`[${logPrefix}] seat read failed`, seatError);
    return 'db_error';
  }
  if (seat) return 'stands';
  if (!row.team_request_id) return 'organiser_must_add';

  // #2061: a yes to a team gives a place when the organiser approves the captain.
  const { data: captain, error: captainError } = await admin
    .from('game_registration_requests')
    .select('status')
    .eq('id', row.team_request_id)
    .maybeSingle();
  if (captainError) {
    console.error(`[${logPrefix}] captain request read failed`, captainError);
    return 'db_error';
  }
  return captain?.status === 'pending' ? 'waits' : 'organiser_must_add';
}

/**
 * The same answer for the page that would show the form: the reason the player
 * cannot ask, or null. Throws when a read fails.
 */
export async function signupRefusal(row: OldRequest, logPrefix: string): Promise<SignupRefusal | null> {
  const answer = await oldRequestAnswer(row, logPrefix);
  if (answer === 'db_error') throw new Error(`[${logPrefix}] the old request could not be read`);
  return answer === 'request_rejected' || answer === 'organiser_must_add' ? answer : null;
}

/** The same answer, for a caller that has only met the unique key. */
export async function readOldRequestAnswer(
  gameId: string,
  userId: string,
  logPrefix: string,
): Promise<OldRequestAnswer> {
  const { data, error } = await getAdminClient()
    .from('game_registration_requests')
    .select(COLUMNS)
    .eq('game_id', gameId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error(`[${logPrefix}] old request read failed`, error);
    return 'db_error';
  }
  return data ? oldRequestAnswer(data, logPrefix) : 'stands';
}
