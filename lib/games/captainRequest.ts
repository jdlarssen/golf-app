import 'server-only';
import type { Database } from '@/lib/database.types';
import { isDuplicateError } from '@/lib/games/duplicateError';
import { organiserSaidNo, wasTurnedDown } from '@/lib/games/turnedDown';
import { textGuardError } from '@/lib/moderation/textGuardError';
import { NoRowsAffectedError, expectAffected } from '@/lib/supabase/affectedRows';
import { getAdminClient } from '@/lib/supabase/admin';

type Requests = Database['public']['Tables']['game_registration_requests'];
type RequestRow = Requests['Row'];

export type CaptainRequest = {
  id: string;
  /** Puts the table back as it was, for a team that got no seat. */
  undo: () => Promise<void>;
  /** The team is in: takes away the closed invitations to the captain's old team. */
  clearOldTeam: () => Promise<void>;
};

export type CaptainRequestError =
  | 'request_rejected'
  | 'already_registered'
  | 'blocked_word'
  | 'db_error';

/**
 * The captain's request for a new team (#3192). UNIQUE (game_id, user_id) holds
 * one request per player, so a closed one is opened again as the new team's,
 * the way a solo request is (`requestApprovalCore`): last in the queue, with the
 * old decision gone.
 *
 * Closed means the player's own no, or a request that was withdrawn, also when
 * the captain who sent the invitation left. The organiser's no stands
 * (`wasTurnedDown`), and so does a request that waits or is approved.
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
      clearOldTeam: async () => {},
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
  if (old && organiserSaidNo(old)) return 'request_rejected';
  const closed = old?.status === 'rejected' || old?.status === 'withdrawn';
  if (!old || !closed || wasTurnedDown(old) || old.brought_by_user_id) return 'already_registered';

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
    if (err instanceof NoRowsAffectedError) return 'already_registered';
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
    clearOldTeam: () => clearOldTeam(old.id),
  };
}

function writeError(step: string, error: { code?: string; message?: string }): 'blocked_word' | 'db_error' {
  if (textGuardError(error) === 'blocked_word') return 'blocked_word';
  console.error(`[submitTeamRegistration] ${step} failed`, error);
  return 'db_error';
}

/**
 * The invitations to the old team hang on the captain's row, which is the new
 * team's now. The closed ones go, as in a swap on the team page; the organiser's
 * no stays. Best effort: a row left behind holds no seat.
 */
async function clearOldTeam(captainRequestId: string): Promise<void> {
  const admin = getAdminClient();
  const { data, error } = await admin
    .from('game_registration_requests')
    .select('id, user_id, status, decided_by_user_id')
    .eq('team_request_id', captainRequestId)
    .in('status', ['rejected', 'withdrawn'])
    .returns<Pick<RequestRow, 'id' | 'user_id' | 'status' | 'decided_by_user_id'>[]>();
  if (error) {
    console.error('[submitTeamRegistration] old team read failed', error);
    return;
  }
  const ids = (data ?? []).filter((row) => !wasTurnedDown(row)).map((row) => row.id);
  if (ids.length === 0) return;
  const { error: deleteError } = await admin
    .from('game_registration_requests')
    .delete()
    .in('id', ids)
    .in('status', ['rejected', 'withdrawn'])
    .select('id');
  if (deleteError) console.error('[submitTeamRegistration] old team delete failed', deleteError);
}
