import 'server-only';
import type { Database } from '@/lib/database.types';
import { isDuplicateError } from '@/lib/games/duplicateError';
import { oldRequestAnswer } from '@/lib/games/oldRequestAnswer';
import { wasTurnedDown } from '@/lib/games/turnedDown';
import { textGuardError } from '@/lib/moderation/textGuardError';
import { NoRowsAffectedError, expectAffected } from '@/lib/supabase/affectedRows';
import { getAdminClient } from '@/lib/supabase/admin';

type Requests = Database['public']['Tables']['game_registration_requests'];
type RequestRow = Requests['Row'];

export type CaptainRequest = {
  id: string;
  /** Puts the table back as it was, for a team that got no seat. */
  undo: () => Promise<void>;
};

export type CaptainRequestError =
  | 'request_rejected'
  | 'organiser_must_add'
  | 'already_registered'
  | 'request_waiting'
  | 'team_invite_waiting'
  | 'blocked_word'
  | 'db_error';

/**
 * #3192: a closed invitation to somebody's team, which the player may open again
 * as a team of their own: their own no, or withdrawn, also when the captain who
 * sent it left. The rule's one home: the signup writes by it, and the team page
 * offers the way there by it.
 */
export function isClosedInvitation(
  row: Pick<RequestRow, 'user_id' | 'status' | 'is_team_captain' | 'decided_by_user_id' | 'brought_by_user_id'>,
): boolean {
  const closed = row.status === 'rejected' || row.status === 'withdrawn';
  return closed && !row.is_team_captain && !wasTurnedDown(row) && !row.brought_by_user_id;
}

/**
 * The captain's request for a new team (#3192). UNIQUE (game_id, user_id) holds
 * one request per player, so a closed invitation to another team is opened again
 * as the new team's, the way a solo request is (`requestApprovalCore`): last in
 * the queue, with the old decision gone (`isClosedInvitation`).
 *
 * Every other request stands: the organiser's no (`wasTurnedDown`), one that
 * waits or is approved, and a captain's own. A captain who withdrew their team
 * is added by the organiser (#2358, owner's choice).
 */
export async function openCaptainRequest(input: {
  gameId: string;
  userId: string;
  teamName: string;
  status: 'pending' | 'approved';
}): Promise<CaptainRequest | CaptainRequestError> {
  const { gameId, userId, teamName, status } = input;
  const admin = getAdminClient();
  const values = {
    status,
    team_name: teamName,
    is_team_captain: true,
    team_request_id: null,
    decided_at: status === 'approved' ? new Date().toISOString() : null,
    decided_by_user_id: status === 'approved' ? userId : null,
  };

  const { data: inserted, error: insertError } = await admin
    .from('game_registration_requests')
    .insert({ game_id: gameId, user_id: userId, ...values })
    .select('id')
    .single<{ id: string }>();
  if (!insertError) {
    return {
      id: inserted.id,
      undo: async () => {
        expectAffected(
          await admin.from('game_registration_requests').delete().eq('id', inserted.id).select('id'),
          'submitTeamRegistration',
        );
      },
    };
  }
  if (!isDuplicateError(insertError)) return writeError('captain insert', insertError);

  const { data: old, error: readError } = await admin
    .from('game_registration_requests')
    .select('*')
    .eq('game_id', gameId)
    .eq('user_id', userId)
    .maybeSingle<RequestRow>();
  if (readError) {
    console.error('[submitTeamRegistration] old request read failed', readError);
    return 'db_error';
  }
  if (!old) return 'already_registered';
  if (!isClosedInvitation(old)) {
    const answer = await oldRequestAnswer(old, 'submitTeamRegistration');
    if (answer === 'waits') return 'request_waiting';
    if (answer === 'invited') return 'team_invite_waiting';
    return answer === 'stands' ? 'already_registered' : answer;
  }

  const reopened = await admin
    .from('game_registration_requests')
    .update({ ...values, message: null, rejection_reason: null, created_at: new Date().toISOString() })
    .eq('id', old.id)
    // Only as it was read: another submit may have opened it in the meantime.
    .eq('status', old.status)
    .select('id');
  if (reopened.error) return writeError('captain reopen', reopened.error);
  try {
    expectAffected(reopened, 'submitTeamRegistration/reopen');
  } catch (err) {
    if (err instanceof NoRowsAffectedError) return status === 'pending' ? 'request_waiting' : 'already_registered';
    throw err;
  }

  return {
    id: old.id,
    undo: async () => {
      const { id, game_id: _game, user_id: _user, ...before } = old;
      expectAffected(
        await admin.from('game_registration_requests').update(before).eq('id', id).select('id'),
        'submitTeamRegistration/undo',
      );
    },
  };
}

function writeError(step: string, error: { code?: string; message?: string }): 'blocked_word' | 'db_error' {
  if (textGuardError(error) === 'blocked_word') return 'blocked_word';
  console.error(`[submitTeamRegistration] ${step} failed`, error);
  return 'db_error';
}
