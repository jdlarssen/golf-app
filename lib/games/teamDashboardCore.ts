import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  getCaptainDisplayName,
  loadInviterTeams,
  pickCaptainRequest,
  pickPendingInvitation,
  type InviterTeams,
} from '@/app/[locale]/signup/[shortId]/team/captainLookup';
import type {
  AppTeamPageGame,
  AppTeamPageMember,
  AppTeamPagePerson,
  AppTeamPageView,
} from '@/lib/games/appRoundInviteView';
import type { Database } from '@/lib/database.types';
import { isClosedInvitation } from '@/lib/games/captainRequest';
import { maybeAutoConfirmParticipation } from '@/lib/games/confirmParticipation';
import { isDuplicateError } from '@/lib/games/duplicateError';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { getGameByShortId } from '@/lib/games/getGameByShortId';
import { isCupRound, isSignupClosed } from '@/lib/games/signupClosed';
import { signupView, type SignupFacts } from '@/lib/games/signupOffer';
import { newTeamEffect, yesEffect } from '@/lib/games/joinEffect';
import { joinTeeGenders } from '@/lib/games/joinTeeGenders';
import { acceptedAtForActor } from '@/lib/games/participantAcceptance';
import { isPlacedElsewhere } from '@/lib/games/teamPlacement';
import {
  addTeammateRow,
  checkTeammatesAreFriends,
  deleteTeamRosterRow,
  readProfileGate,
  resolveTeamSize,
  SHORT_ID_PATTERN,
  type AcceptDeclineError,
  type AcceptDeclineResult,
  type TeamSlotFailReason,
} from '@/lib/games/teamRegistrationCore';
import { flightForTeam, type TeamPlayer } from '@/lib/games/teamScope';
import { organiserSaidNo, wasTurnedDown } from '@/lib/games/turnedDown';
import { markReadOnVisit } from '@/lib/notifications/markRead';
import { notify } from '@/lib/notifications/notify';
import { notifyInvitedToTeam } from '@/lib/notifications/notifyInvitedToTeam';
import { expectAffected, NoRowsAffectedError } from '@/lib/supabase/affectedRows';
import { getAdminClient } from '@/lib/supabase/admin';
import { emailMatchPattern } from '@/lib/supabase/emailMatch';
import { displayNameForOthers } from '@/lib/users/displayName';

/**
 * The team page (`/signup/[shortId]/team`) and its actions, shared by the web
 * and the app's route (#2840). Reads and writes run on the service role, so the
 * ownership checks live here: only the team's current captain manages the
 * team, and a request or an invitation is only ever the caller's own.
 * `userId` comes from the verified session or token, never from a body.
 */

type RequestStatus = 'pending' | 'approved' | 'rejected' | 'withdrawn';

/**
 * What `attachToCaptainTeamCore` can answer beside the common codes:
 * `team_unknown` — the invitation is real, but we cannot tell which team it
 * belongs to (#1343). `team_changed` — the player already has a request in the
 * game, and it is closed or not on this team (#3192). Nothing was done.
 */
export type AttachTeamResult = AcceptDeclineResult | { ok: false; error: 'team_unknown' | 'team_changed' };

/**
 * What the captain's «Fjern fra laget» and «Send på nytt» can answer. #3192:
 * `team_changed` — the row changed while the server worked, was turned down, or
 * (to send again) does not wait any more. Nothing was done.
 */
export type ManageTeammateError = AcceptDeclineError | 'team_changed';
export type ManageTeammateResult = { ok: true } | { ok: false; error: ManageTeammateError };

/**
 * #2358: the captain hands the captaincy to a teammate.
 */
export type TransferCaptaincyResult =
  | { ok: true }
  | {
      ok: false;
      error:
        | 'not_authed'
        | 'not_found'
        | 'game_locked'
        | 'signup_closed'
        | 'not_approved'
        /** #2607: a guest has no login and cannot be captain (0228). */
        | 'captain_is_guest'
        | 'db_error';
    };

export type AddTeamMemberError =
  | 'not_found'
  | 'game_locked'
  | 'signup_closed'
  /** #2840: every seat on the team is taken. */
  | 'team_full'
  | 'teammate_not_friend'
  | 'already_registered'
  /** #3192: a request in the round, and no place. Never says what became of it. */
  | 'friend_unavailable'
  | 'db_error';

const SLOT_ERROR: Record<TeamSlotFailReason, AddTeamMemberError> = {
  alreadyRegistered: 'already_registered',
  unavailable: 'friend_unavailable',
  dbError: 'db_error',
  unexpected: 'db_error',
};

export type AddTeamMemberResult =
  | {
      ok: true;
      /** With `replaceRequestId`: whether the old row is gone. */
      replaced?: boolean;
    }
  | { ok: false; error: AddTeamMemberError };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The child request and its captain row, when `userId` is that team's current
 * captain. After a captaincy transfer (#2358) `team_request_id` points at the
 * new captain, so the old one no longer manages the team; a captain whose own
 * request is closed does not either.
 */
async function loadOwnTeamChild(
  userId: string,
  childRequestId: string,
): Promise<{
  child: {
    id: string;
    game_id: string;
    user_id: string;
    team_request_id: string;
    team_name: string | null;
    status: RequestStatus;
    decided_by_user_id: string | null;
  };
  captainReq: { user_id: string; team_name: string | null; status: string };
} | null | 'db_error'> {
  const admin = getAdminClient();
  const { data: child, error: childError } = await admin
    .from('game_registration_requests')
    .select('id, game_id, user_id, team_request_id, team_name, status, decided_by_user_id')
    .eq('id', childRequestId)
    .maybeSingle<{
      id: string;
      game_id: string;
      user_id: string;
      team_request_id: string | null;
      team_name: string | null;
      status: RequestStatus;
      decided_by_user_id: string | null;
    }>();
  // #2840: a failed read is not «not your team» (I3).
  if (childError) {
    console.error('[loadOwnTeamChild] teammate read failed', { childRequestId, childError });
    return 'db_error';
  }
  if (!child || !child.team_request_id) return null;

  const { data: captainReq, error: captainError } = await admin
    .from('game_registration_requests')
    .select('user_id, team_name, status')
    .eq('id', child.team_request_id)
    .maybeSingle<{ user_id: string; team_name: string | null; status: string }>();
  if (captainError) {
    console.error('[loadOwnTeamChild] captain read failed', { childRequestId, captainError });
    return 'db_error';
  }
  if (
    !captainReq ||
    captainReq.user_id !== userId ||
    captainReq.status === 'withdrawn' ||
    captainReq.status === 'rejected'
  ) {
    return null;
  }
  return { child: { ...child, team_request_id: child.team_request_id }, captainReq };
}

/**
 * The captain removes a teammate before the start: the child request and the
 * roster row go, and the teammate is told. #3192: a request that changed since
 * it was read removes nothing, and a seat that cannot be removed puts the
 * request back.
 */
export async function removeTeamMemberCore(
  userId: string,
  input: { shortId: string; requestId: string },
): Promise<ManageTeammateResult> {
  if (!SHORT_ID_PATTERN.test(input.shortId)) {
    return { ok: false, error: 'not_found' };
  }
  const own = await loadOwnTeamChild(userId, input.requestId);
  if (own === 'db_error') {
    return { ok: false, error: 'db_error' };
  }
  if (!own) {
    return { ok: false, error: 'not_found' };
  }
  const { child, captainReq } = own;
  // #3192: a closed request holds nothing to remove. A seat its player has on
  // the team is the organiser's (`seatOnly`).
  if (child.status !== 'pending' && child.status !== 'approved') {
    return { ok: false, error: 'team_changed' };
  }

  const game = await getGameByShortId(input.shortId);
  if (!game || game.id !== child.game_id) {
    return { ok: false, error: 'not_found' };
  }
  // #2445: a draft answers like a game that does not exist.
  if (game.status === 'draft') {
    return { ok: false, error: 'not_found' };
  }
  if (game.status !== 'scheduled') {
    return { ok: false, error: 'game_locked' };
  }
  // The team freezes at the deadline; the organiser makes the last changes.
  if (isSignupClosed(game)) {
    return { ok: false, error: 'signup_closed' };
  }

  const admin = getAdminClient();
  // #3192: a captain the organiser took off the round has no team to take
  // anyone from. One who still waits has no seat yet, and may.
  if (captainReq.status === 'approved') {
    const { data: captainSeat, error: captainSeatError } = await admin
      .from('game_players')
      .select('user_id')
      .eq('game_id', game.id)
      .eq('user_id', userId)
      .maybeSingle();
    if (captainSeatError) {
      console.error('[removeTeamMember] captain seat read failed', { gameId: game.id, captainSeatError });
      return { ok: false, error: 'db_error' };
    }
    if (!captainSeat) return { ok: false, error: 'team_changed' };
  }

  // #3192: the request goes first, and only as it was read. 0 rows means the
  // teammate answered or the organiser decided in the meantime: the seat stays.
  let whole;
  try {
    [whole] = expectAffected(
      await admin
        .from('game_registration_requests')
        .delete()
        .eq('id', child.id)
        .eq('team_request_id', child.team_request_id)
        .eq('status', child.status)
        .select('*'),
      'removeTeamMember',
    );
  } catch (deleteReqError) {
    if (deleteReqError instanceof NoRowsAffectedError) {
      return { ok: false, error: 'team_changed' };
    }
    console.error('[removeTeamMember] request delete failed', deleteReqError);
    return { ok: false, error: 'db_error' };
  }
  // Only the row on the captain's team: a teammate who said no may have a seat
  // of their own.
  const removed = await deleteTeamRosterRow({
    gameId: game.id,
    captainUserId: userId,
    memberUserId: child.user_id,
    context: 'removeTeamMember',
  });
  if (!removed.ok) {
    // #2223: put the request back, so the captain can try again.
    try {
      expectAffected(
        await admin.from('game_registration_requests').insert(whole!).select('id'),
        'removeTeamMember/restore',
      );
    } catch (restoreError) {
      console.error('[removeTeamMember] request not put back', {
        requestId: child.id,
        restoreError,
      });
    }
    return { ok: false, error: 'db_error' };
  }

  // #3192: a seat elsewhere in the round is theirs, and the notice says so. A
  // failed read sends no notice: it must not say the wrong thing.
  const inRound = removed.seat ? false : await hasSeat(game.id, child.user_id);
  if (inRound !== 'db_error') {
    await notify({
      userId: child.user_id,
      kind: 'registration_rejected',
      payload: {
        game_id: game.id,
        game_name: game.name,
        // App-generated reason → localised at render time via catalog (#583).
        reason_code: inRound ? 'team_removed_still_in_round' : 'team_removed',
      },
    }).catch((err) => console.error('[removeTeamMember] notify failed', err));
  }

  expireGameCache(game.id);
  return { ok: true };
}

async function hasSeat(gameId: string, userId: string): Promise<boolean | 'db_error'> {
  const { data, error } = await getAdminClient()
    .from('game_players')
    .select('user_id')
    .eq('game_id', gameId)
    .eq('user_id', userId)
    .maybeSingle();
  if (error) {
    console.error('[removeTeamMember] seat read failed', { gameId, error });
    return 'db_error';
  }
  return data !== null;
}

/**
 * Sends the `team_invite` again to a teammate who has not answered.
 */
export async function resendTeamInviteCore(
  userId: string,
  input: { shortId: string; requestId: string },
): Promise<ManageTeammateResult> {
  if (!SHORT_ID_PATTERN.test(input.shortId)) {
    return { ok: false, error: 'not_found' };
  }
  const own = await loadOwnTeamChild(userId, input.requestId);
  if (own === 'db_error') {
    return { ok: false, error: 'db_error' };
  }
  if (!own) {
    return { ok: false, error: 'not_found' };
  }
  const { child, captainReq } = own;

  const game = await getGameByShortId(input.shortId);
  if (!game || game.id !== child.game_id) {
    return { ok: false, error: 'not_found' };
  }
  // #2445: a draft answers like a game that does not exist — the push would
  // carry its name.
  if (game.status === 'draft') {
    return { ok: false, error: 'not_found' };
  }
  if (game.status !== 'scheduled') {
    return { ok: false, error: 'game_locked' };
  }
  if (isSignupClosed(game)) {
    return { ok: false, error: 'signup_closed' };
  }

  // #3192: only an invitation that still waits is sent again.
  if (child.status !== 'pending') {
    return { ok: false, error: 'team_changed' };
  }

  const captainName = await getCaptainDisplayName(userId);
  await notifyInvitedToTeam({
    recipientUserId: child.user_id,
    gameId: game.id,
    gameShortId: game.short_id,
    gameName: game.name,
    teamRequestId: child.team_request_id,
    teamName: captainReq.team_name ?? child.team_name,
    invitedByName: captainName,
  });

  return { ok: true };
}

/**
 * #2358: the move itself (who may do it, who may take it, which rows move)
 * lives in `transfer_team_captaincy` (0194), in one transaction. This is the
 * gate: it sends the REAL caller as the actor, because the function runs as the
 * service role and cannot read `auth.uid()`.
 */
export async function transferCaptaincyCore(
  userId: string,
  input: { shortId: string; requestId: string },
): Promise<TransferCaptaincyResult> {
  if (!SHORT_ID_PATTERN.test(input.shortId) || !UUID_PATTERN.test(input.requestId)) {
    return { ok: false, error: 'not_found' };
  }

  const game = await getGameByShortId(input.shortId);
  if (!game) {
    return { ok: false, error: 'not_found' };
  }
  // #2445: a draft answers like a game that does not exist.
  if (game.status === 'draft') {
    return { ok: false, error: 'not_found' };
  }
  if (game.status !== 'scheduled') {
    return { ok: false, error: 'game_locked' };
  }
  // The team freezes at the deadline. The function runs only on the service
  // role (no grant to authenticated), so this gate is the only way in.
  if (isSignupClosed(game)) {
    return { ok: false, error: 'signup_closed' };
  }

  const { data, error } = await getAdminClient().rpc('transfer_team_captaincy', {
    p_game_id: game.id,
    p_actor_user_id: userId,
    p_new_captain_request_id: input.requestId,
  });
  if (error) {
    console.error('[transferCaptaincy] rpc failed', { gameId: game.id, error });
    return { ok: false, error: 'db_error' };
  }

  const outcome = (data as { outcome?: string } | null)?.outcome;
  switch (outcome) {
    case 'ok':
      expireGameCache(game.id);
      return { ok: true };
    case 'game_locked':
      return { ok: false, error: 'game_locked' };
    case 'not_approved':
      return { ok: false, error: 'not_approved' };
    case 'new_captain_is_guest':
      return { ok: false, error: 'captain_is_guest' };
    // Not the caller's team to manage, or no team: the same answer the other
    // team actions give a stranger.
    case 'not_allowed':
    case 'not_a_teammate':
    case 'game_not_found':
      return { ok: false, error: 'not_found' };
    default:
      console.error('[transferCaptaincy] unexpected outcome', { gameId: game.id, data });
      return { ok: false, error: 'db_error' };
  }
}

/**
 * Chunk 9: someone invited by e-mail before #2840 logged in and opened the team
 * page. They have an open `invitations` row for the game but no request row
 * (the captain could not make one without a user id). This finds the captain
 * who invited them and makes the request row now.
 *
 * #2840: no friendship is required here. The invitation was sent before the
 * friends-only rule, and it is the captain's own choice of teammate.
 *
 * `ctx.userClient` carries the caller's auth: `befriend_inviter` is gated on
 * `auth.uid()` (the invitee).
 */
export async function attachToCaptainTeamCore(
  userId: string,
  input: { shortId: string; invitationId: string },
  ctx: { userClient: SupabaseClient<Database> },
): Promise<AttachTeamResult> {
  if (!SHORT_ID_PATTERN.test(input.shortId)) {
    return { ok: false, error: 'not_found' };
  }
  const profile = await readProfileGate(userId, 'attachToCaptainTeam');
  if (profile !== 'ok') return { ok: false, error: profile };
  const admin = getAdminClient();

  const game = await getGameByShortId(input.shortId);
  if (!game) {
    return { ok: false, error: 'not_found' };
  }
  // #2445: a draft answers like a game that does not exist.
  if (game.status === 'draft') {
    return { ok: false, error: 'not_found' };
  }
  if (game.status !== 'scheduled') {
    return { ok: false, error: 'game_locked' };
  }
  // #543: closed signups apply to e-mail-invited teammates too. #2482: and
  // past the deadline.
  if (isSignupClosed(game)) {
    return { ok: false, error: 'signup_closed' };
  }

  // The invitation must be this user's (matching address). #1437: expiry is
  // enforced like the login gate (#1348); this also covers the window between
  // the page load and the tap.
  const { data: invitation } = await admin
    .from('invitations')
    .select('id, email, game_id, invited_by')
    .eq('id', input.invitationId)
    .gt('expires_at', new Date().toISOString())
    .maybeSingle<{ id: string; email: string; game_id: string | null; invited_by: string }>();
  if (!invitation || invitation.game_id !== game.id) {
    return { ok: false, error: 'not_found' };
  }
  // The admin client skips RLS, so ownership is checked here.
  const { data: userRow } = await admin
    .from('users')
    .select('email')
    .eq('id', userId)
    .maybeSingle<{ email: string }>();
  if (!userRow?.email || userRow.email.toLowerCase() !== invitation.email.toLowerCase()) {
    return { ok: false, error: 'not_found' };
  }

  // Every active captain request in the game, newest first. pickCaptainRequest
  // chooses: the inviter wins when they are captain, otherwise it is a guess
  // (`source: 'fallback'`) and we stop below (#1343).
  const { data: captains } = await admin
    .from('game_registration_requests')
    .select('id, user_id, team_name, status')
    .eq('game_id', game.id)
    .eq('is_team_captain', true)
    .in('status', ['pending', 'approved'])
    .order('created_at', { ascending: false })
    .returns<{ id: string; user_id: string; team_name: string | null; status: RequestStatus }[]>();
  let picked = pickCaptainRequest(captains ?? [], invitation.invited_by);
  // #2358: the inviter may have handed the captaincy on since. The team map is
  // read only when the inviter is not captain themself.
  if (picked && picked.source !== 'invited_by') {
    const inviterTeams = await loadInviterTeams(
      admin,
      game.id,
      (captains ?? []).map((c) => c.id),
    );
    picked = pickCaptainRequest(captains ?? [], invitation.invited_by, inviterTeams);
  }
  if (!picked) {
    return { ok: false, error: 'not_found' };
  }
  // A guess is worse than no link: the player would stand on a stranger's
  // team. The page shows the same stop, but the guard stands here too — an old
  // tab can post the action whatever the page showed (#1343).
  if (picked.source !== 'invited_by') {
    return { ok: false, error: 'team_unknown' };
  }
  const captain = picked.row;

  // The captain's status: open mode means approved (in at once), manual
  // approval means pending (waits with the rest of the team).
  const childStatus = captain.status;
  const decidedAt = childStatus === 'approved' ? new Date().toISOString() : null;

  const { data: inserted, error: insertError } = await admin
    .from('game_registration_requests')
    .insert({
      game_id: game.id,
      user_id: userId,
      status: childStatus,
      team_name: captain.team_name,
      is_team_captain: false,
      team_request_id: captain.id,
      decided_at: decidedAt,
      decided_by_user_id: childStatus === 'approved' ? captain.user_id : null,
    })
    .select('id')
    .single<{ id: string }>();

  if (insertError) {
    if (isDuplicateError(insertError)) {
      return answerExistingRequest(admin, game.id, userId, captain.id);
    }
    console.error('[attachToCaptainTeam] insert failed', insertError);
    return { ok: false, error: 'db_error' };
  }

  // Open mode: on the captain's team in game_players at once. A captain with
  // no team number gets no row for the teammate (#2061/#2072).
  //
  // #2223: a failed read or write rolls the child request back and answers
  // db_error before the invitation is consumed, so «Bli med på lag» is still
  // there for the next try.
  if (childStatus === 'approved') {
    const { data: captainPlayer, error: captainPlayerError } = await admin
      .from('game_players')
      .select('team_number, flight_number, withdrawn_at')
      .eq('game_id', game.id)
      .eq('user_id', captain.user_id)
      .maybeSingle<Omit<TeamPlayer, 'user_id'>>();
    if (captainPlayerError) {
      console.error('[attachToCaptainTeam] captain player lookup failed', {
        gameId: game.id,
        userId,
        captainUserId: captain.user_id,
        error: captainPlayerError,
      });
      await rollbackAttachRequest(inserted.id);
      return { ok: false, error: 'db_error' };
    }
    const teamNumber = captainPlayer?.team_number ?? null;

    if (teamNumber === null) {
      console.error('[attachToCaptainTeam] captain has no team number', {
        gameId: game.id,
        userId,
        captainUserId: captain.user_id,
      });
    } else {
      // #2209: the player's tee category from the profile, clamped to the tee.
      const teeGenders = await joinTeeGenders(game.id, [userId]);
      const { error: playerError } = await admin.from('game_players').upsert(
        {
          game_id: game.id,
          user_id: userId,
          team_number: teamNumber,
          // #2290: the flight follows the team (the captain's in best ball).
          flight_number: flightForTeam(
            game.game_mode,
            [{ ...captainPlayer!, user_id: captain.user_id }],
            userId,
            teamNumber,
          ),
          course_handicap: null,
          // #463: the user joins a team themself, so confirmed at once.
          accepted_at: acceptedAtForActor(userId, userId),
          tee_gender: teeGenders[userId],
        },
        { onConflict: 'game_id,user_id', ignoreDuplicates: true },
      );
      if (playerError) {
        console.error('[attachToCaptainTeam] player upsert failed', {
          gameId: game.id,
          userId,
          error: playerError,
        });
        await rollbackAttachRequest(inserted.id);
        return { ok: false, error: 'db_error' };
      }
    }
  }

  // Mark the invitation accepted. The player is on the team by now, so a
  // failed flip is only logged.
  const { error: acceptError } = await admin
    .from('invitations')
    .update({ accepted_at: new Date().toISOString() })
    .eq('id', invitation.id);
  if (acceptError) {
    console.error('[attachToCaptainTeam] invitation accept failed', {
      invitationId: invitation.id,
      error: acceptError,
    });
  }

  // #481/#676: befriend the inviter. For team-scoped games the invitation is
  // still pending at login, so befriend_inviter no-ops in verifyCode; it fires
  // here, after accepted_at above. Gated on auth.uid() (the invitee), so it
  // runs with the caller's client, never admin. Best effort.
  if (invitation.invited_by !== userId) {
    const { error: befriendError } = await ctx.userClient.rpc('befriend_inviter', {
      p_inviter: invitation.invited_by,
    });
    if (befriendError) {
      console.error('[attachToCaptainTeam] befriend_inviter failed', befriendError);
    }
  }

  await notify({
    userId: captain.user_id,
    kind: 'registration_approved',
    payload: { game_id: game.id, game_name: game.name },
  }).catch((err) => console.error('[attachToCaptainTeam] notify failed', err));

  expireGameCache(game.id);
  return { ok: true };
}

/**
 * #3192: the player already has a request in the game. Already attached in a
 * parallel tab is a success; a closed one, or one on another team, is not.
 */
async function answerExistingRequest(
  admin: ReturnType<typeof getAdminClient>,
  gameId: string,
  userId: string,
  captainRequestId: string,
): Promise<AttachTeamResult> {
  const { data: own, error } = await admin
    .from('game_registration_requests')
    .select('status, team_request_id')
    .eq('game_id', gameId)
    .eq('user_id', userId)
    .maybeSingle<{ status: RequestStatus; team_request_id: string | null }>();
  if (error) {
    console.error('[attachToCaptainTeam] own request read failed', { gameId, userId, error });
    return { ok: false, error: 'db_error' };
  }
  const onThisTeam =
    own?.team_request_id === captainRequestId && (own.status === 'pending' || own.status === 'approved');
  return onThisTeam ? { ok: true } : { ok: false, error: 'team_changed' };
}

/**
 * Compensation for attachToCaptainTeamCore (#2223): drops the child request it
 * just inserted when the roster step failed. A failed rollback is logged and
 * never thrown out.
 */
async function rollbackAttachRequest(requestId: string): Promise<void> {
  try {
    expectAffected(
      await getAdminClient()
        .from('game_registration_requests')
        .delete()
        .eq('id', requestId)
        .select('id'),
      'attachToCaptainTeam',
    );
  } catch (rollbackErr) {
    console.error('[attachToCaptainTeam] request rollback failed', rollbackErr);
  }
}

/**
 * #2840: the captain fills a free seat on their team with a friend, or swaps a
 * teammate who said no (`replaceRequestId`, a child row that is rejected or
 * withdrawn) for one. The teammate is written exactly as in the team submit
 * (`addTeammateRow`).
 */
export async function addTeamMemberCore(
  userId: string,
  input: { shortId: string; friendId: string; replaceRequestId?: string | null },
): Promise<AddTeamMemberResult> {
  const { shortId } = input;
  const friendId = String(input.friendId ?? '');
  const replaceRequestId = input.replaceRequestId ? String(input.replaceRequestId) : null;
  if (!SHORT_ID_PATTERN.test(shortId)) {
    return { ok: false, error: 'not_found' };
  }
  if (replaceRequestId !== null && !UUID_PATTERN.test(replaceRequestId)) {
    return { ok: false, error: 'not_found' };
  }
  if (!UUID_PATTERN.test(friendId)) {
    return { ok: false, error: 'teammate_not_friend' };
  }

  const game = await getGameByShortId(shortId);
  // #2445: a draft answers like a game that does not exist.
  if (!game || game.status === 'draft') {
    return { ok: false, error: 'not_found' };
  }
  const admin = getAdminClient();

  // The caller's own active captain row in this game.
  const { data: captainReq, error: captainError } = await admin
    .from('game_registration_requests')
    .select('id, status, team_name')
    .eq('game_id', game.id)
    .eq('user_id', userId)
    .eq('is_team_captain', true)
    .maybeSingle<{ id: string; status: RequestStatus; team_name: string | null }>();
  if (captainError) {
    console.error('[addTeamMember] captain lookup failed', { gameId: game.id, error: captainError });
    return { ok: false, error: 'db_error' };
  }
  if (!captainReq || (captainReq.status !== 'pending' && captainReq.status !== 'approved')) {
    return { ok: false, error: 'not_found' };
  }

  if (game.status !== 'scheduled') {
    return { ok: false, error: 'game_locked' };
  }
  if (isSignupClosed(game)) {
    return { ok: false, error: 'signup_closed' };
  }
  const teamSize = resolveTeamSize(game.mode_config);
  if (teamSize === null) {
    return { ok: false, error: 'not_found' };
  }

  const { data: children, error: childrenError } = await admin
    .from('game_registration_requests')
    .select('id, user_id, status, decided_by_user_id')
    .eq('game_id', game.id)
    .eq('team_request_id', captainReq.id)
    .returns<
      { id: string; user_id: string; status: RequestStatus; decided_by_user_id: string | null }[]
    >();
  if (childrenError) {
    console.error('[addTeamMember] team lookup failed', { gameId: game.id, error: childrenError });
    return { ok: false, error: 'db_error' };
  }
  const team = children ?? [];
  const oldRow = replaceRequestId === null ? null : team.find((c) => c.id === replaceRequestId);
  if (oldRow === undefined || oldRow?.status === 'pending' || oldRow?.status === 'approved') {
    return { ok: false, error: 'not_found' };
  }
  // An open request holds a seat, but not for someone seated on another team.
  // So does a seat on this team, whatever the request says (#3192).
  const seats = await readTeamSeats(
    admin,
    game.id,
    { userId, status: captainReq.status },
    team.map((c) => c.user_id),
  );
  if (!seats.ok) {
    console.error('[addTeamMember] seat lookup failed', { gameId: game.id, error: seats.error });
    return { ok: false, error: 'db_error' };
  }
  const taken = new Set(seats.onTeam);
  for (const c of team) {
    if ((c.status === 'pending' || c.status === 'approved') && !seats.elsewhere.has(c.user_id)) {
      taken.add(c.user_id);
    }
  }
  if (taken.size >= teamSize - 1) {
    return { ok: false, error: 'team_full' };
  }

  if (friendId === userId) {
    return { ok: false, error: 'already_registered' };
  }
  const friendCheck = await checkTeammatesAreFriends(userId, [friendId], 'addTeamMember');
  if (friendCheck !== 'ok') {
    return { ok: false, error: friendCheck };
  }

  // Not in this round already: a request of any status (unique per game and
  // user). A roster row the organiser added is checked in `addTeammateRow`,
  // the one home of that rule for the team submit and this action alike.
  const { data: existingReq, error: existingReqError } = await admin
    .from('game_registration_requests')
    .select('id')
    .eq('game_id', game.id)
    .eq('user_id', friendId)
    .maybeSingle<{ id: string }>();
  if (existingReqError) {
    console.error('[addTeamMember] registration lookup failed', {
      gameId: game.id,
      error: existingReqError,
    });
    return { ok: false, error: 'db_error' };
  }
  if (existingReq) {
    const { data: seat, error: seatError } = await admin
      .from('game_players')
      .select('user_id')
      .eq('game_id', game.id)
      .eq('user_id', friendId)
      .is('withdrawn_at', null)
      .maybeSingle<{ user_id: string }>();
    if (seatError) {
      console.error('[addTeamMember] friend seat lookup failed', { gameId: game.id, error: seatError });
      return { ok: false, error: 'db_error' };
    }
    return { ok: false, error: seat ? 'already_registered' : 'friend_unavailable' };
  }

  // The captain's team and flight. ASSUMPTION (#2840): the roster row follows
  // the captain whenever the captain is approved with a team number — the same
  // rule as acceptTeamInvite — so an approved teammate is never left without
  // a roster row.
  let teamNumber: number | null = null;
  let flightNumber: number | null = null;
  if (captainReq.status === 'approved') {
    const { data: captainPlayer, error: captainPlayerError } = await admin
      .from('game_players')
      .select('team_number, flight_number, withdrawn_at')
      .eq('game_id', game.id)
      .eq('user_id', userId)
      .maybeSingle<Omit<TeamPlayer, 'user_id'>>();
    if (captainPlayerError) {
      console.error('[addTeamMember] captain player lookup failed', {
        gameId: game.id,
        error: captainPlayerError,
      });
      return { ok: false, error: 'db_error' };
    }
    // #3192: a captain the organiser took off the round has no team to fill.
    if (!captainPlayer) return { ok: false, error: 'not_found' };
    teamNumber = captainPlayer.team_number;
    if (teamNumber !== null) {
      flightNumber = flightForTeam(
        game.game_mode,
        [{ ...captainPlayer, user_id: userId }],
        friendId,
        teamNumber,
      );
    }
  }

  const captainName = await getCaptainDisplayName(userId);
  const slot = await addTeammateRow({
    game,
    captainId: userId,
    captainName,
    captainRequestId: captainReq.id,
    captainStatus: captainReq.status,
    teamName: captainReq.team_name,
    memberId: friendId,
    teamNumber,
    flightNumber,
    context: 'addTeamMember',
  });
  if (!slot.ok) {
    return {
      ok: false,
      error: SLOT_ERROR[slot.reason],
    };
  }

  let replaced: boolean | undefined;
  if (oldRow !== null && wasTurnedDown(oldRow)) {
    // The friend is in, and the organiser's no stays.
    replaced = false;
  } else if (oldRow !== null) {
    try {
      expectAffected(
        await admin
          .from('game_registration_requests')
          .delete()
          .eq('id', oldRow.id)
          .eq('team_request_id', captainReq.id)
          .select('id'),
        'addTeamMember',
      );
      replaced = true;
    } catch (deleteErr) {
      // The new teammate is in. The old row is rejected or withdrawn and holds
      // no seat, so the answer is ok, with the miss said out loud.
      console.error('[addTeamMember] old row delete failed', deleteErr);
      replaced = false;
    }
  }

  expireGameCache(game.id);
  return replaced === undefined ? { ok: true } : { ok: true, replaced };
}

/**
 * Opening the team page (#2201, #2759): confirms a seat the captain gave you
 * (#463), then marks the game's team varsler read. The web page runs the same
 * two calls in `after()`; the app's route calls this.
 */
export async function onTeamPageVisit(gameId: string, userId: string): Promise<void> {
  await maybeAutoConfirmParticipation({ gameId, userId });
  await markReadOnVisit({ userId, surface: 'teamSignup', entityId: gameId });
}

// #2840: the view's shape lives with the app's wire types, which the app can
// import; these names stay for the web page and the tests.
export type TeamDashboardPerson = AppTeamPagePerson;
export type TeamDashboardMember = AppTeamPageMember;
export type TeamDashboardGame = AppTeamPageGame;
export type TeamDashboardView = { kind: 'not_found' } | AppTeamPageView;

type TeamMemberRow = {
  id: string;
  user_id: string;
  status: RequestStatus;
  is_team_captain: boolean;
  team_name: string | null;
  team_request_id: string | null;
  decided_by_user_id: string | null;
  decided_at: string | null;
};

type CaptainRequestRow = {
  id: string;
  user_id: string;
  team_name: string | null;
  status: RequestStatus;
};

/**
 * The roster, as the captain's team sees it. The team page and «add a friend»
 * both read it here, so the two always agree on the free seats (audit
 * 2026-11-20).
 *  - `elsewhere`: of `memberUserIds`, those the organiser placed on another
 *    team (`isPlacedElsewhere`). An old invitation holds no seat here.
 *  - `onTeam`: everyone else with the captain's team number (#3192). They hold
 *    a seat, whatever their request says, and also without one.
 *  - `teamNumber`: the captain's, and `captainSeated`: the captain is in the
 *    round now.
 *  - `onRoster`: everyone with a place in the round, `seated`: those of them who
 *    have not withdrawn.
 */
async function readTeamSeats(
  admin: ReturnType<typeof getAdminClient>,
  gameId: string,
  captain: { userId: string; status: RequestStatus } | undefined,
  memberUserIds: string[],
): Promise<
  | {
      ok: true;
      elsewhere: Set<string>;
      onTeam: string[];
      teamNumber: number | null;
      captainSeated: boolean;
      onRoster: Set<string>;
      seated: Set<string>;
    }
  | { ok: false; error: { message?: string } }
> {
  const { data, error } = await admin
    .from('game_players')
    .select('user_id, team_number, withdrawn_at')
    .eq('game_id', gameId)
    .returns<{ user_id: string; team_number: number | null; withdrawn_at: string | null }[]>();
  if (error) return { ok: false, error };
  const seatByUser = new Map((data ?? []).map((p) => [p.user_id, p]));
  const captainSeat = captain ? seatByUser.get(captain.userId) : undefined;
  const elsewhere = new Set(
    memberUserIds.filter((id) =>
      isPlacedElsewhere(seatByUser.get(id), { status: captain?.status, seat: captainSeat }),
    ),
  );
  const teamNumber = captainSeat?.team_number ?? null;
  const onTeam =
    teamNumber === null
      ? []
      : (data ?? [])
          .filter((p) => p.team_number === teamNumber && p.withdrawn_at === null && p.user_id !== captain?.userId)
          .map((p) => p.user_id);
  return {
    ok: true,
    elsewhere,
    onTeam,
    teamNumber,
    captainSeated: captainSeat !== undefined && captainSeat.withdrawn_at === null,
    onRoster: new Set(seatByUser.keys()),
    seated: new Set((data ?? []).filter((p) => p.withdrawn_at === null).map((p) => p.user_id)),
  };
}

/**
 * #3192: where the roster has a teammate with an open request, when it is not
 * on this team. The request stands as it is, and the captain can still remove
 * it; these only say what the page shows.
 *  - `onOtherTeam`: in the round now, on another team. Not said when the
 *    captain is approved and out of the round themself: no team to compare with.
 *  - `notInRound`: said yes, but has no place on the roster, where the team has
 *    its seats. A player who withdrew during the round still has theirs, and
 *    so does the captain: the team keeps its number. Also when the captain is
 *    taken off the round themself (`captainOut`).
 */
function placeInRound(
  row: { user_id: string; status: RequestStatus },
  captainStatus: RequestStatus | undefined,
  seats: Extract<Awaited<ReturnType<typeof readTeamSeats>>, { ok: true }>,
  captainOut: boolean,
): { onOtherTeam?: true; notInRound?: true } {
  if (row.status !== 'pending' && row.status !== 'approved') return {};
  if (seats.elsewhere.has(row.user_id) && seats.seated.has(row.user_id)) {
    return captainStatus === 'approved' && !seats.captainSeated ? {} : { onOtherTeam: true };
  }
  const teamHasSeats = captainStatus === 'approved' && (seats.teamNumber !== null || captainOut);
  return row.status === 'approved' &&
    teamHasSeats &&
    !seats.onRoster.has(row.user_id)
    ? { notInRound: true }
    : {};
}

type DecidedRow = Pick<TeamMemberRow, 'user_id' | 'status' | 'decided_by_user_id' | 'decided_at'>;

/**
 * #3192: `closedBy` on the team page: the player's own no, or the organiser's.
 * A captain has no no of their own, so a rejected captain is the organiser's
 * answer, also when the organiser is the captain. The teammates closed by the
 * same person at the same time went down with the team.
 */
function closedBy(row: DecidedRow, captain: DecidedRow | undefined): { closedBy?: 'self' | 'organiser' } {
  const teamTurnedDown = captain?.status === 'rejected' && captain.decided_by_user_id !== null;
  const withTheTeam =
    teamTurnedDown &&
    row.status === 'rejected' &&
    row.decided_by_user_id === captain.decided_by_user_id &&
    row.decided_at === captain.decided_at;
  if (withTheTeam || organiserSaidNo(row)) return { closedBy: 'organiser' };
  const closed = row.status === 'rejected' || row.status === 'withdrawn';
  return closed && row.decided_by_user_id === row.user_id ? { closedBy: 'self' } : {};
}

/**
 * #3192: the signup page has the team form for a player whose old request is
 * closed (`signupView`). The facts it needs beside the roster are about rounds
 * without teams and rounds by invitation only, and never give the form.
 */
function takesTeamFrom(game: SignupFacts['game'], isAlreadyRegistered: boolean): boolean {
  return (
    signupView({
      game,
      isAlreadyRegistered,
      requestView: 'none',
      hasPendingInvitation: false,
      isClubMember: false,
      viewerIsFriend: false,
      isFull: false,
    }) === 'team_form'
  );
}

/**
 * #2840: a failed read must not look like «no team» (I3, #877). The page's
 * error boundary and the app route's 500 take it from here. The display-name
 * read further down stays best effort, as it always was.
 */
function throwRead(what: string, error: { message?: string }): never {
  throw new Error(`[loadTeamDashboard] ${what} read failed: ${error.message ?? 'unknown'}`);
}

/** The player's team number in the round; null without a seat or without a team. */
async function readTeamNumber(
  admin: ReturnType<typeof getAdminClient>,
  gameId: string,
  userId: string,
): Promise<number | null> {
  const { data, error } = await admin
    .from('game_players')
    .select('team_number')
    .eq('game_id', gameId)
    .eq('user_id', userId)
    .maybeSingle<{ team_number: number | null }>();
  if (error) throwRead('captain seat', error);
  return data?.team_number ?? null;
}

/**
 * The team page's read (#199 chunks 8+9). Three roles share it:
 *   - captain: every teammate with a status;
 *   - member: the team and the caller's own answer;
 *   - invited_unknown: someone invited by e-mail who has no request row yet,
 *     offered «Bli med på lag» when we know which team it is.
 */
export async function loadTeamDashboard(
  shortId: string,
  userId: string,
): Promise<TeamDashboardView> {
  const game = await getGameByShortId(shortId);
  // #2445: a draft answers like a game that does not exist, for everyone.
  if (!game || game.status === 'draft') {
    return { kind: 'not_found' };
  }
  const view: TeamDashboardGame = {
    id: game.id,
    shortId: game.short_id,
    name: game.name,
    courseName: game.courses?.name ?? null,
    joinEffect: newTeamEffect(game.registration_mode),
    // The team can no longer change: past the deadline, or the round has
    // started. True after the start too, so an app build that only knows this
    // field hides the team buttons as well.
    signupsClosed: game.status !== 'scheduled' || isSignupClosed(game),
    started: game.status !== 'scheduled',
    inCup: isCupRound(game),
    teamSize: resolveTeamSize(game.mode_config),
    teeOffAt: game.scheduled_tee_off_at,
    ...(game.timezone ? { timezone: game.timezone } : {}),
  };

  const admin = getAdminClient();

  // The caller's own row decides the role.
  const { data: myRow, error: myRowError } = await admin
    .from('game_registration_requests')
    .select('id, user_id, status, is_team_captain, team_name, team_request_id, decided_by_user_id, decided_at, brought_by_user_id')
    .eq('game_id', game.id)
    .eq('user_id', userId)
    .maybeSingle<TeamMemberRow & { brought_by_user_id: string | null }>();
  if (myRowError) throwRead('own row', myRowError);

  if (!myRow) {
    // No request row: an open invitation for the game may offer «Bli med».
    const { data: userRow, error: userError } = await admin
      .from('users')
      .select('email')
      .eq('id', userId)
      .maybeSingle<{ email: string }>();
    if (userError) throwRead('own e-mail', userError);
    if (!userRow?.email) return { kind: 'no_team', game: view };

    // No unique on (email, game_id): both the organiser and a captain may have
    // invited the same address, so read every open one and let
    // pickPendingInvitation choose (#1343). #1437: unexpired only.
    const { data: invitations, error: invitationsError } = await admin
      .from('invitations')
      .select('id, email, invited_by')
      .filter('email', 'imatch', emailMatchPattern(userRow.email))
      .eq('game_id', game.id)
      .is('accepted_at', null)
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false })
      .returns<{ id: string; email: string; invited_by: string }[]>();
    if (invitationsError) throwRead('invitations', invitationsError);
    if (!invitations || invitations.length === 0) return { kind: 'no_team', game: view };

    // The captain rows decide which invitation is a certain team match, so
    // they are read before the invitation is picked (#1343).
    const { data: captains, error: captainsError } = await admin
      .from('game_registration_requests')
      .select('id, user_id, team_name, status')
      .eq('game_id', game.id)
      .eq('is_team_captain', true)
      .in('status', ['pending', 'approved'])
      .order('created_at', { ascending: false })
      .returns<CaptainRequestRow[]>();
    if (captainsError) throwRead('captain rows', captainsError);
    const captainRows = captains ?? [];
    // #2358: a captain who handed on the captaincy is still on the team.
    const inviterTeams: InviterTeams = await loadInviterTeams(
      admin,
      game.id,
      captainRows.map((r) => r.id),
    );
    const pendingInvitation = pickPendingInvitation(invitations, [
      ...captainRows.map((r) => r.user_id),
      ...inviterTeams.keys(),
    ]);
    if (!pendingInvitation) return { kind: 'no_team', game: view };

    // Only when we KNOW the team: the inviter is captain in the game (#1343).
    const picked = pickCaptainRequest(captainRows, pendingInvitation.invited_by, inviterTeams);
    if (picked?.source !== 'invited_by') {
      return { kind: 'team_unknown', game: view, noCaptain: picked === null };
    }
    return {
      kind: 'invited_unknown',
      // As `attachToCaptainTeamCore`: a captain who waits gives no seat yet.
      game: {
        ...view,
        joinEffect: yesEffect(
          picked.row.status === 'approved' ? await readTeamNumber(admin, game.id, picked.row.user_id) : null,
        ),
      },
      invitationId: pendingInvitation.id,
      captainName: await getCaptainDisplayName(picked.row.user_id),
      teamName: picked.row.team_name,
    };
  }

  const captainRequestId = myRow.is_team_captain ? myRow.id : myRow.team_request_id;
  if (!captainRequestId) {
    return { kind: 'solo', game: view };
  }

  const { data: allRows, error: allRowsError } = await admin
    .from('game_registration_requests')
    .select('id, user_id, status, is_team_captain, team_name, team_request_id, decided_by_user_id, decided_at')
    .or(`id.eq.${captainRequestId},team_request_id.eq.${captainRequestId}`)
    .returns<TeamMemberRow[]>();
  if (allRowsError) throwRead('team rows', allRowsError);
  const rows = allRows ?? [];
  const captainRow = rows.find((r) => r.is_team_captain);

  // Your own row always shows, so the page never loses the person looking at it.
  const childRows = rows.filter((r) => !r.is_team_captain);
  const seats = await readTeamSeats(
    admin,
    game.id,
    captainRow && { userId: captainRow.user_id, status: captainRow.status },
    childRows.map((r) => r.user_id),
  );
  if (!seats.ok) throwRead('team seats', seats.error);
  // #3192: a seat on the team counts as on it, with a closed request or none.
  const isOpen = (r: { status: RequestStatus }) => r.status === 'pending' || r.status === 'approved';
  const seatOnly = new Set(
    seats.onTeam.filter((id) => !childRows.some((r) => r.user_id === id && isOpen(r))),
  );
  // #3192: approved, and the organiser has taken them off the round.
  const captainOut = captainRow?.status === 'approved' && !seats.onRoster.has(captainRow.user_id);
  const memberRows = childRows
    .filter((r) => r.id === myRow.id || !seats.elsewhere.has(r.user_id))
    .map((r) => (seatOnly.has(r.user_id) ? { ...r, status: 'approved' as const } : r));
  const seatedWithoutRow = [...seatOnly].filter((id) => !childRows.some((r) => r.user_id === id));

  // Display names, best effort. #2207: a teammate without a name shows as the
  // masked address — the full one never leaves the server.
  const { data: userRows } = await admin
    .from('users')
    .select('id, name, email, nickname, is_guest')
    .in('id', [...rows.map((r) => r.user_id), ...seatedWithoutRow])
    .returns<
      { id: string; name: string | null; email: string; nickname: string | null; is_guest: boolean }[]
    >();
  const usersById = new Map(
    (userRows ?? []).map((u) => [
      u.id,
      {
        name: displayNameForOthers({ name: u.name, email: u.email }) ?? '',
        isGuest: u.is_guest,
      },
    ]),
  );

  return {
    kind: myRow.is_team_captain ? 'captain' : 'member',
    game: { ...view, joinEffect: yesEffect(seats.teamNumber) },
    myRowId: myRow.id,
    // As your own row says below: a seat on the team is a yes.
    myStatus: seatOnly.has(userId) ? 'approved' : myRow.status,
    teamName: captainRow?.team_name ?? myRow.team_name ?? null,
    captain: captainRow
      ? {
          requestId: captainRow.id,
          userId: captainRow.user_id,
          displayName: usersById.get(captainRow.user_id)?.name ?? null,
          status: captainRow.status,
          ...closedBy(captainRow, captainRow),
          ...(captainOut ? { notInRound: true as const } : {}),
          ...(!isOpen(captainRow) && seats.captainSeated ? { hasSeat: true as const } : {}),
        }
      : null,
    members: [
      ...memberRows,
      ...seatedWithoutRow.map((id) => ({
        id,
        user_id: id,
        status: 'approved' as const,
        decided_by_user_id: null,
        decided_at: null,
      })),
    ].map((r) => ({
      requestId: r.id,
      userId: r.user_id,
      displayName: usersById.get(r.user_id)?.name ?? null,
      status: r.status,
      isGuest: usersById.get(r.user_id)?.isGuest ?? true,
      ...closedBy(r, captainRow),
      ...(wasTurnedDown(r) ? { turnedDown: true as const } : {}),
      ...(seatOnly.has(r.user_id) ? { seatOnly: true as const } : {}),
      ...(seats.seated.has(r.user_id) ? { hasSeat: true as const } : {}),
      ...placeInRound(r, captainRow?.status, seats, captainOut),
    })),
    ...(isClosedInvitation(myRow) && takesTeamFrom(game, seats.onRoster.has(userId))
      ? { canSignUpOwnTeam: true as const }
      : {}),
  };
}
