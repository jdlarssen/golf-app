import 'server-only';
import {
  getCaptainDisplayName,
} from '@/app/[locale]/signup/[shortId]/team/captainLookup';
import { consumeRegistrationRateLimit } from '@/lib/auth/registrationRateLimit';
import { readFriendIds } from '@/lib/friends/getFriendIds';
import { openCaptainRequest } from '@/lib/games/captainRequest';
import { isDuplicateError } from '@/lib/games/duplicateError';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { getGameByShortId } from '@/lib/games/getGameByShortId';
import { joinTeeGenders } from '@/lib/games/joinTeeGenders';
import { oldRequestAnswer } from '@/lib/games/oldRequestAnswer';
import { hasAcceptedTeamInvite } from '@/lib/games/teamCaptaincy';
import { writeSignupTeamName } from '@/lib/games/signupTeamName';
import { acceptedAtForActor } from '@/lib/games/participantAcceptance';
import {
  gameModeSupportsTeams,
  TEAM_NAME_MAX,
  TEAM_NAME_MIN,
} from '@/lib/games/registration';
import { isSignupClosed } from '@/lib/games/signupClosed';
import { maxTeamsForSize } from '@/lib/games/teamFormatLimits';
import { flightForTeam, type TeamPlayer } from '@/lib/games/teamScope';
import { notify } from '@/lib/notifications/notify';
import { notifyInvitedToTeam } from '@/lib/notifications/notifyInvitedToTeam';
import { NoRowsAffectedError, expectAffected } from '@/lib/supabase/affectedRows';
import { getAdminClient } from '@/lib/supabase/admin';
import { effectiveRegistrationCap } from '@/lib/wizard/fitsPlayerCount';

/**
 * Team registration (#199 chunks 8+9), shared by the web actions in
 * `app/[locale]/signup/[shortId]/teamActions.ts` and the app's routes (#2840).
 *
 * The captain names the team and picks N−1 teammates. A teammate is always a
 * friend of the captain (#2840, owner's choice): the members arrive as user ids
 * and every one of them must be in the captain's accepted friendships before
 * anything is written. A typed address and the team invitation mail are gone
 * from this flow; an `invitations` row sent before #2840 still attaches through
 * `attachToCaptainTeamCore`.
 *
 * Writes go through the service role, so the gates here are the enforcement.
 * `userId` must come from the caller's verified session or token, never from a
 * form or a body. The callers keep what is theirs: redirects, the honeypot and
 * `getClientIp` on the web, the token and the status codes in a route.
 *
 *   1. Captain row in `game_registration_requests` (`is_team_captain = true`).
 *   2. Open mode: `claim_open_registration_seat` gives the captain a seat and a
 *      team number, or the captain row is rolled back.
 *   3. Per teammate: a child request with the captain's status, and in open
 *      mode a `game_players` row on the captain's team (rolled back on failure).
 *      A failed teammate does not undo the rest: the captain gets a team with
 *      an open seat and the per-slot result.
 */

/** Short ids are eight lowercase letters or digits. */
export const SHORT_ID_PATTERN = /^[0-9a-z]{8}$/;

/**
 * Slot failure codes. Rendered via `signup.slotFailReason.*` on the call site;
 * the core returns the code, not a translated string.
 */
export type TeamSlotFailReason = 'alreadyRegistered' | 'unavailable' | 'dbError' | 'unexpected';

/** One result per picked teammate, keyed on the user id the captain sent. */
export type TeamSlotResult =
  | { ok: true; outcome: 'known_added'; userId: string }
  | { ok: false; userId: string; reason: TeamSlotFailReason };

export type TeamRegistrationError =
  | 'not_authed'
  | 'profile_incomplete'
  | 'game_not_found'
  | 'wrong_type'
  | 'wrong_mode'
  | 'game_locked'
  | 'signup_closed'
  | 'mode_does_not_support_teams'
  | 'team_name_invalid'
  | 'slots_count_wrong'
  /** #2840: the same friend picked for two seats. */
  | 'duplicate_members'
  | 'self_in_slots'
  /** #2840: a teammate who is not the captain's friend (or no such user). */
  | 'teammate_not_friend'
  | 'already_registered'
  /** #3192: their own request waits for the organiser. */
  | 'request_waiting'
  /** #3192: another captain's invitation waits for their answer. */
  | 'team_invite_waiting'
  /** #3192: the organiser turned the captain's request down, and that stands. */
  | 'request_rejected'
  /** #3192: they withdrew the team, or were taken off the round. */
  | 'organiser_must_add'
  | 'rate_limited'
  | 'game_full'
  /** #3019: the word filter (0259) refused the team name. */
  | 'blocked_word'
  | 'db_error';

export type TeamRegistrationResult =
  | { ok: true; captainRequestId: string; slotResults: TeamSlotResult[] }
  | { ok: false; error: TeamRegistrationError };

export type AcceptDeclineError =
  | 'not_authed'
  | 'profile_incomplete'
  | 'not_found'
  | 'game_locked'
  | 'signup_closed'
  | 'db_error';

export type AcceptDeclineResult = { ok: true } | { ok: false; error: AcceptDeclineError };

/**
 * The answer to a team invitation. `not_pending` (#3192): the request was
 * decided already. `organiser_must_add`: they said yes before, and the way back
 * into the round goes through the organiser. Nothing was written.
 */
export type TeamInviteAnswerError = AcceptDeclineError | 'not_pending' | 'organiser_must_add';

export type TeamInviteAnswerResult = { ok: true } | { ok: false; error: TeamInviteAnswerError };

/**
 * Team size from `mode_config`: Texas scramble has `team_size: 2 | 3 | 4`, best
 * ball `team_size: 2`. Null when the mode has no teams.
 */
export function resolveTeamSize(
  modeConfig: { team_size?: number } | null | undefined,
): number | null {
  if (!modeConfig) return null;
  const size = modeConfig.team_size;
  if (typeof size !== 'number' || size < 2) return null;
  return size;
}

/**
 * The profile gate the web action used to redirect on. A failed read answers
 * `db_error`, never «no profile» (#1863).
 */
export async function readProfileGate(
  userId: string,
  context: string,
): Promise<'ok' | 'profile_incomplete' | 'db_error'> {
  const { data, error } = await getAdminClient()
    .from('users')
    .select('profile_completed_at')
    .eq('id', userId)
    .maybeSingle<{ profile_completed_at: string | null }>();
  if (error) {
    console.error(`[${context}] profile lookup failed`, { userId, error });
    return 'db_error';
  }
  return data?.profile_completed_at ? 'ok' : 'profile_incomplete';
}

/**
 * #2840: the teammate rule's one home. Every id must be an accepted friend of
 * the captain and a live account. A deleted account is filtered the way
 * `getTeamCandidates` does it (`deleted_at is null`, #1012), and reads as «not a
 * friend you can pick». A failed read throws nothing out: it answers
 * `db_error`, so «we don't know» never reads as «friend» or «not a friend».
 */
export async function checkTeammatesAreFriends(
  captainId: string,
  memberIds: readonly string[],
  context: string,
): Promise<'ok' | 'teammate_not_friend' | 'db_error'> {
  if (memberIds.length === 0) return 'ok';
  let friendIds: string[];
  try {
    friendIds = await readFriendIds(captainId);
  } catch (err) {
    console.error(`[${context}] friend lookup failed`, { captainId, err });
    return 'db_error';
  }
  const friends = new Set(friendIds);
  if (memberIds.some((id) => !friends.has(id))) return 'teammate_not_friend';

  const { data, error } = await getAdminClient()
    .from('users')
    .select('id')
    .in('id', [...memberIds])
    .is('deleted_at', null)
    .returns<{ id: string }[]>();
  if (error) {
    console.error(`[${context}] teammate lookup failed`, { captainId, error });
    return 'db_error';
  }
  const live = new Set((data ?? []).map((u) => u.id));
  return memberIds.every((id) => live.has(id)) ? 'ok' : 'teammate_not_friend';
}

/**
 * The captain submits the team. A failed teammate does not roll back the rest:
 * the team keeps an open seat the captain can fill later from the team page.
 */
export async function submitTeamRegistrationCore(
  userId: string,
  input: { shortId: string; teamName: string; memberIds: string[] },
  ctx: { ip: string | null },
): Promise<TeamRegistrationResult> {
  const shortId = String(input.shortId ?? '').trim();
  const teamName = String(input.teamName ?? '').trim();
  const memberIds = Array.isArray(input.memberIds) ? input.memberIds.map((id) => String(id)) : [];

  if (!SHORT_ID_PATTERN.test(shortId)) {
    return { ok: false, error: 'game_not_found' };
  }
  if (teamName.length < TEAM_NAME_MIN || teamName.length > TEAM_NAME_MAX) {
    return { ok: false, error: 'team_name_invalid' };
  }

  const profile = await readProfileGate(userId, 'submitTeamRegistration');
  if (profile !== 'ok') return { ok: false, error: profile };

  const game = await getGameByShortId(shortId);
  if (!game) {
    return { ok: false, error: 'game_not_found' };
  }
  // #2445: a draft answers like a game that does not exist.
  if (game.status === 'draft') {
    return { ok: false, error: 'game_not_found' };
  }
  if (game.registration_type !== 'team' && game.registration_type !== 'both') {
    return { ok: false, error: 'wrong_type' };
  }
  if (game.registration_mode === 'invite_only') {
    return { ok: false, error: 'wrong_mode' };
  }
  if (game.status !== 'scheduled') {
    return { ok: false, error: 'game_locked' };
  }
  // #543: closed signups, as in the solo flow. #2482: also past the deadline.
  if (isSignupClosed(game)) {
    return { ok: false, error: 'signup_closed' };
  }
  if (!gameModeSupportsTeams(game.game_mode)) {
    return { ok: false, error: 'mode_does_not_support_teams' };
  }

  const teamSize = resolveTeamSize(game.mode_config);
  if (teamSize === null) {
    return { ok: false, error: 'mode_does_not_support_teams' };
  }

  // The captain is one of the N players, so the members are N−1.
  if (memberIds.length !== teamSize - 1) {
    return { ok: false, error: 'slots_count_wrong' };
  }
  if (memberIds.includes(userId)) {
    return { ok: false, error: 'self_in_slots' };
  }
  if (new Set(memberIds).size !== memberIds.length) {
    return { ok: false, error: 'duplicate_members' };
  }

  // #2840: before any write, the rate-limit bucket included.
  const friendCheck = await checkTeammatesAreFriends(userId, memberIds, 'submitTeamRegistration');
  if (friendCheck !== 'ok') {
    return { ok: false, error: friendCheck };
  }

  // One team submit counts as one registration: a captain filling three seats
  // is not punished for it. The per-game bucket is the natural limit.
  const rateLimit = await consumeRegistrationRateLimit({
    userId,
    ip: ctx.ip ?? 'unknown',
    gameId: game.id,
  });
  if (!rateLimit.ok) {
    return { ok: false, error: 'rate_limited' };
  }

  const admin = getAdminClient();
  const captainStatus = game.registration_mode === 'open' ? 'approved' : 'pending';

  // Captain row. UNIQUE (game_id, user_id) catches a double submit; a closed
  // invitation to another team is opened again (#3192).
  const captainRequest = await openCaptainRequest({
    gameId: game.id,
    userId,
    teamName,
    status: captainStatus,
  });
  if (typeof captainRequest === 'string') {
    return { ok: false, error: captainRequest };
  }
  const captainRequestId = captainRequest.id;

  const captainName = await getCaptainDisplayName(userId);

  // Open mode: the captain takes a seat now. Manual approval waits for the
  // organiser's approveRequest; the cap applies to open self-registration only
  // (#2011, owner's choice A).
  //
  // #2060/#2062: claim_open_registration_seat (0177) decides the cap, picks the
  // team number and writes the captain's row in one call that locks the game,
  // so two captains arriving together can no longer take the same number.
  // Seats, not rows: a team holds its full size from the moment it exists. The
  // number is the lowest in 1..maxTeamsForSize(teamSize) no active row has.
  let assignedTeamNumber: number | null = null;
  if (captainStatus === 'approved') {
    // #2482: the format's team cap or the organiser's, whichever is lower.
    const cap = effectiveRegistrationCap(game.game_mode, { team_size: teamSize }, game.registration_cap);
    // #2209: the captain's tee category from the profile, clamped to the tee.
    const captainTee = (await joinTeeGenders(game.id, [userId]))[userId];
    const { data: claim, error: claimError } = await admin.rpc('claim_open_registration_seat', {
      p_game_id: game.id,
      p_user_id: userId,
      p_seat_team_size: teamSize,
      p_max_teams: maxTeamsForSize(teamSize),
      // #463: the captain signs up themself, so confirmed at once.
      p_accepted_at: acceptedAtForActor(userId, userId)!,
      p_new_team_size: teamSize,
      ...(cap !== null ? { p_cap: cap } : {}),
      p_tee_gender: captainTee,
    });
    if (claimError) {
      console.error('[submitTeamRegistration] captain seat claim failed', claimError);
    }
    const { outcome, team_number: claimedTeam } = (claimError ? {} : (claim ?? {})) as {
      outcome?: string;
      team_number?: number | null;
    };
    if (outcome === 'ok') {
      assignedTeamNumber = claimedTeam ?? null;
    } else {
      // The claim refused or failed. It runs after the captain row exists, so
      // roll that row back either way: no team without players (AGENTS.md trap
      // 5), and a retry must start clean — a request row left behind would
      // answer the retry with already_registered (#667).
      //
      // already_on_roster (#2072): the captain already has a game_players row
      // (added by the organiser without a team), so the new team would get no
      // number. The captain is already registered, so that is the answer.
      let rejection: TeamRegistrationError = 'db_error';
      if (!claimError && outcome === 'already_on_roster') {
        rejection = 'already_registered';
      } else if (
        !claimError &&
        (outcome === 'game_full' ||
          outcome === 'game_locked' ||
          outcome === 'signup_closed' ||
          outcome === 'game_not_found')
      ) {
        rejection = outcome;
      }
      if (rejection === 'db_error' && !claimError) {
        console.error('[submitTeamRegistration] unexpected seat claim outcome', claim);
      }
      // 0 rows = failure, not success (trap 2 / I3).
      try {
        await captainRequest.undo();
      } catch (rollbackErr) {
        // The compensation failed and the request row stays behind. Log it,
        // but answer the captain instead of throwing a 500.
        console.error('[submitTeamRegistration] captain rollback failed', rollbackErr);
      }
      return { ok: false, error: rejection };
    }
  }

  const slotResults: TeamSlotResult[] = [];
  for (const memberId of memberIds) {
    try {
      slotResults.push(
        await addTeammateRow({
          game,
          captainId: userId,
          captainName,
          captainRequestId,
          captainStatus,
          teamName,
          memberId,
          teamNumber: assignedTeamNumber,
          flightNumber: assignedTeamNumber,
          context: 'submitTeamRegistration',
        }),
      );
    } catch (err) {
      console.error('[submitTeamRegistration] slot threw', err);
      slotResults.push({ ok: false, userId: memberId, reason: 'unexpected' });
    }
  }

  // #2479: open signup places the team at once, so its name comes with it.
  if (assignedTeamNumber !== null) {
    await writeSignupTeamName(game.id, assignedTeamNumber, teamName, 'submitTeamRegistration');
  }

  // Manual approval: tell the organiser a request is waiting. Open mode needs
  // no action from them, and signups can come in a flock.
  if (game.created_by && captainStatus === 'pending') {
    await notify({
      userId: game.created_by,
      kind: 'registration_request',
      payload: {
        game_id: game.id,
        game_name: game.name,
        // Structured fields; «(kaptein for …)» is composed at render time (#583).
        requester_name: captainName,
        team_name: teamName,
        request_id: captainRequestId,
      },
    }).catch((err) => console.error('[submitTeamRegistration] admin notify failed', err));
  }

  expireGameCache(game.id);

  return { ok: true, captainRequestId, slotResults };
}

/**
 * One known teammate on a captain's team: the child request with the captain's
 * status, the roster row in open mode when the captain has a team number, and
 * the `team_invite`. Shared by the team submit and the team page's «add a
 * friend» (`addTeamMemberCore`), so the two can never write a teammate apart.
 *
 * #2223: when the roster row cannot be written, the child request is rolled
 * back so a retry starts clean, and the invite is not sent.
 */
export async function addTeammateRow(opts: {
  game: { id: string; short_id: string; name: string };
  captainId: string;
  captainName: string | null;
  captainRequestId: string;
  captainStatus: 'pending' | 'approved';
  teamName: string | null;
  memberId: string;
  teamNumber: number | null;
  flightNumber: number | null;
  context: string;
}): Promise<TeamSlotResult> {
  const { game, captainId, captainRequestId, captainStatus, memberId, context } = opts;
  const admin = getAdminClient();

  // A roster row of their own (the organiser added them, with no request)
  // means the friend is in the round already. Without this check the child
  // request went in, the roster upsert below skipped the existing row, and the
  // captain saw the friend on the team although the roster said otherwise.
  const { data: rosterRow, error: rosterError } = await admin
    .from('game_players')
    .select('user_id')
    .eq('game_id', game.id)
    .eq('user_id', memberId)
    .maybeSingle<{ user_id: string }>();
  if (rosterError) {
    console.error(`[${context}] roster lookup failed`, { gameId: game.id, userId: memberId, rosterError });
    return { ok: false, userId: memberId, reason: 'dbError' };
  }
  if (rosterRow) {
    return { ok: false, userId: memberId, reason: 'alreadyRegistered' };
  }

  // #2223: undo the child request so a retry starts clean.
  const rollbackChild = async () => {
    try {
      expectAffected(
        await admin
          .from('game_registration_requests')
          .delete()
          .eq('team_request_id', captainRequestId)
          .eq('user_id', memberId)
          .select('id'),
        context,
      );
    } catch (rollbackErr) {
      console.error(`[${context}] child rollback failed`, rollbackErr);
    }
  };

  const { error: childError } = await admin.from('game_registration_requests').insert({
    game_id: game.id,
    user_id: memberId,
    status: captainStatus,
    team_name: opts.teamName,
    is_team_captain: false,
    team_request_id: captainRequestId,
    decided_at: captainStatus === 'approved' ? new Date().toISOString() : null,
    decided_by_user_id: captainStatus === 'approved' ? captainId : null,
  });
  if (childError) {
    // #3192: a request, and no place in the round. The captain is not told what
    // became of the request, so every such friend gets the same answer.
    if (isDuplicateError(childError)) {
      return { ok: false, userId: memberId, reason: 'unavailable' };
    }
    console.error(`[${context}] child insert failed`, childError);
    return { ok: false, userId: memberId, reason: 'dbError' };
  }

  if (captainStatus === 'approved' && opts.teamNumber !== null) {
    // #2209: the teammate's own tee category, not the column default.
    const teeGenders = await joinTeeGenders(game.id, [memberId]);
    const { data: insertedPlayers, error: playerError } = await admin
      .from('game_players')
      .upsert(
        {
          game_id: game.id,
          user_id: memberId,
          team_number: opts.teamNumber,
          flight_number: opts.flightNumber,
          course_handicap: null,
          // #463: the captain adds a teammate, so not confirmed yet.
          accepted_at: acceptedAtForActor(captainId, memberId),
          tee_gender: teeGenders[memberId],
        },
        { onConflict: 'game_id,user_id', ignoreDuplicates: true },
      )
      .select('user_id');
    if (playerError) {
      console.error(`[${context}] player upsert failed`, {
        gameId: game.id,
        userId: memberId,
        error: playerError,
      });
      await rollbackChild();
      return { ok: false, userId: memberId, reason: 'dbError' };
    }
    // 0 rows: a roster row appeared after the check above (the organiser added
    // the friend at the same moment). The friend is not on this team.
    if (!insertedPlayers || insertedPlayers.length === 0) {
      await rollbackChild();
      return { ok: false, userId: memberId, reason: 'alreadyRegistered' };
    }
  }

  // Best effort. #463: the team_invite nudges the teammate; no player_added on
  // top. Push from notify() reaches players who are away from the app.
  await notifyInvitedToTeam({
    recipientUserId: memberId,
    gameId: game.id,
    gameShortId: game.short_id,
    gameName: game.name,
    teamRequestId: captainRequestId,
    teamName: opts.teamName,
    invitedByName: opts.captainName,
  });

  return { ok: true, outcome: 'known_added', userId: memberId };
}

type OwnRequestRow = {
  id: string;
  game_id: string;
  user_id: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  team_request_id: string | null;
  team_name: string | null;
  is_team_captain: boolean;
  decided_by_user_id: string | null;
};

/**
 * A teammate says yes. Their request becomes approved, and they go on the
 * captain's team in `game_players` — only when the captain already has a team
 * number. Otherwise the row waits for the organiser's approval with the rest of
 * the team (#2061). A yes that is given already gives no seat again: a player
 * the organiser has taken off the round is added by the organiser (#3192,
 * `oldRequestAnswer`).
 */
export async function acceptTeamInviteCore(
  userId: string,
  input: { shortId: string; requestId: string },
): Promise<TeamInviteAnswerResult> {
  const { shortId, requestId } = input;
  if (!SHORT_ID_PATTERN.test(shortId)) {
    return { ok: false, error: 'not_found' };
  }
  const profile = await readProfileGate(userId, 'acceptTeamInvite');
  if (profile !== 'ok') return { ok: false, error: profile };
  const admin = getAdminClient();

  const { data: req, error: reqError } = await admin
    .from('game_registration_requests')
    .select('id, game_id, user_id, status, team_request_id, team_name, is_team_captain, decided_by_user_id')
    .eq('id', requestId)
    .maybeSingle<OwnRequestRow>();

  // Error ≠ absence (#1445): a transient failure must not read as «this
  // invitation does not exist».
  if (reqError) {
    console.error('[acceptTeamInvite] request lookup failed', { requestId, error: reqError });
    return { ok: false, error: 'db_error' };
  }
  if (!req || req.user_id !== userId) {
    return { ok: false, error: 'not_found' };
  }
  // #2440: only a team member's own row, one with a captain. A solo request or
  // the captain's own request waits for the organiser.
  const captainRequestId = req.team_request_id;
  if (!captainRequestId || req.is_team_captain) {
    return { ok: false, error: 'not_found' };
  }
  if (req.status === 'rejected' || req.status === 'withdrawn') {
    return { ok: false, error: 'not_pending' };
  }

  const game = await getGameByShortId(shortId);
  if (!game || game.id !== req.game_id) {
    return { ok: false, error: 'not_found' };
  }
  // #2445: a draft answers like a game that does not exist.
  if (game.status === 'draft') {
    return { ok: false, error: 'not_found' };
  }
  if (game.status !== 'scheduled') {
    return { ok: false, error: 'game_locked' };
  }
  // #543: closed signups freeze a teammate's yes too. #2482: so does the deadline.
  if (isSignupClosed(game)) {
    return { ok: false, error: 'signup_closed' };
  }

  // The captain's team number. No row or no number (manual approval, the
  // captain waits for the organiser) → the teammate waits too: approveRequest
  // puts the whole team on one team (#2061).
  // #2440: the captain's row must be in this game. The database holds a team link to
  // one game for signed-in users (0280); the service role passes that guard.
  const { data: captainReqRow, error: captainReqError } = await admin
    .from('game_registration_requests')
    .select('user_id')
    .eq('id', captainRequestId)
    .eq('game_id', game.id)
    .maybeSingle<{ user_id: string }>();
  if (captainReqError) {
    console.error('[acceptTeamInvite] captain request lookup failed', {
      requestId,
      error: captainReqError,
    });
    return { ok: false, error: 'db_error' };
  }
  if (!captainReqRow) {
    return { ok: false, error: 'not_found' };
  }
  if (req.status === 'approved') {
    const old = await oldRequestAnswer(req, 'acceptTeamInvite');
    return old === 'stands' || old === 'waits'
      ? { ok: true }
      : { ok: false, error: old === 'db_error' ? old : 'organiser_must_add' };
  }
  const { data: captainPlayer, error: captainPlayerError } = await admin
    .from('game_players')
    .select('team_number, flight_number, withdrawn_at')
    .eq('game_id', game.id)
    .eq('user_id', captainReqRow.user_id)
    .maybeSingle<Omit<TeamPlayer, 'user_id'>>();
  if (captainPlayerError) {
    console.error('[acceptTeamInvite] captain player lookup failed', {
      requestId,
      error: captainPlayerError,
    });
    return { ok: false, error: 'db_error' };
  }
  const teamNumber: number | null = captainPlayer?.team_number ?? null;
  const captainRow: TeamPlayer | null = captainPlayer
    ? { ...captainPlayer, user_id: captainReqRow.user_id }
    : null;

  const decidedAt = new Date().toISOString();
  // #3192: only a request that still waits is answered. 0 rows = decided in the
  // meantime, and then there is no seat either.
  try {
    expectAffected(
      await admin
        .from('game_registration_requests')
        .update({ status: 'approved', decided_at: decidedAt, decided_by_user_id: userId })
        .eq('id', req.id)
        .eq('status', 'pending')
        .select('id'),
      'acceptTeamInvite',
    );
  } catch (updateErr) {
    if (updateErr instanceof NoRowsAffectedError) return { ok: false, error: 'not_pending' };
    console.error('[acceptTeamInvite] update failed', updateErr);
    return { ok: false, error: 'db_error' };
  }

  if (teamNumber !== null) {
    // #2209: the player's tee category from the profile, clamped to the tee.
    const teeGenders = await joinTeeGenders(game.id, [userId]);
    const { error: playerError } = await admin.from('game_players').upsert(
      {
        game_id: game.id,
        user_id: userId,
        team_number: teamNumber,
        // #2290: the flight follows the team — the captain's flight in best
        // ball, where the organiser may have grouped pairs into flights.
        flight_number: flightForTeam(
          game.game_mode,
          captainRow ? [captainRow] : [],
          userId,
          teamNumber,
        ),
        course_handicap: null,
        // #463: the player accepts themself, so confirmed at once.
        accepted_at: acceptedAtForActor(userId, userId),
        tee_gender: teeGenders[userId],
      },
      { onConflict: 'game_id,user_id', ignoreDuplicates: true },
    );
    if (playerError) {
      console.error('[acceptTeamInvite] player upsert failed', playerError);
      await undoYes(req.id, decidedAt);
      return { ok: false, error: 'db_error' };
    }
  }

  expireGameCache(game.id);
  return { ok: true };
}

/**
 * #3192: the yes did not give a seat, so the request waits again and a new try
 * answers it. Only the yes given at `decidedAt`; any later answer stands.
 */
async function undoYes(requestId: string, decidedAt: string): Promise<void> {
  try {
    expectAffected(
      await getAdminClient()
        .from('game_registration_requests')
        .update({ status: 'pending', decided_at: null, decided_by_user_id: null })
        .eq('id', requestId)
        .eq('status', 'approved')
        .eq('decided_at', decidedAt)
        .select('id'),
      'acceptTeamInvite/undo',
    );
  } catch (undoErr) {
    console.error('[acceptTeamInvite] the yes could not be undone', { requestId, undoErr });
  }
}

/**
 * Removes a teammate's roster row, but only the one on the captain's team: the
 * row must carry the captain's own team number. A teammate who said no may
 * since have a seat of their own (the organiser added them), and that seat is
 * not the team's to take. No captain team number means the team has no roster
 * rows yet (manual approval), so there is nothing to remove.
 */
export async function deleteTeamRosterRow(opts: {
  gameId: string;
  captainUserId: string;
  memberUserId: string;
  context: string;
}): Promise<{ ok: true; seat: { accepted_at: string | null } | null } | { ok: false }> {
  const { gameId, captainUserId, memberUserId, context } = opts;
  const admin = getAdminClient();
  const { data: captainPlayer, error: captainError } = await admin
    .from('game_players')
    .select('team_number')
    .eq('game_id', gameId)
    .eq('user_id', captainUserId)
    .maybeSingle<{ team_number: number | null }>();
  if (captainError) {
    console.error(`[${context}] captain roster read failed`, { gameId, captainError });
    return { ok: false };
  }
  const teamNumber = captainPlayer?.team_number ?? null;
  // Intended ok with no delete: also when the captain's request is pending
  // and the organiser removed the captain's roster row — no team seat is left.
  if (teamNumber === null) return { ok: true, seat: null };

  // 0 rows is normal: manual approval, or the teammate never took the seat.
  const { data: removed, error: deleteError } = await admin
    .from('game_players')
    .delete()
    .eq('game_id', gameId)
    .eq('user_id', memberUserId)
    .eq('team_number', teamNumber)
    .select('accepted_at');
  if (deleteError) {
    console.error(`[${context}] player delete failed`, { gameId, userId: memberUserId, deleteError });
    return { ok: false };
  }
  return { ok: true, seat: removed?.[0] ?? null };
}

/**
 * A teammate says no. Their own row becomes rejected, and the captain gets a
 * `team_member_withdrew`, with `said_no` when they had not said yes (#3192).
 */
export async function declineTeamInviteCore(
  userId: string,
  input: { shortId: string; requestId: string },
): Promise<TeamInviteAnswerResult> {
  const { shortId, requestId } = input;
  if (!SHORT_ID_PATTERN.test(shortId)) {
    return { ok: false, error: 'not_found' };
  }
  const profile = await readProfileGate(userId, 'declineTeamInvite');
  if (profile !== 'ok') return { ok: false, error: profile };
  const admin = getAdminClient();

  const { data: req, error: reqError } = await admin
    .from('game_registration_requests')
    .select('id, game_id, user_id, status, team_request_id, team_name, is_team_captain, decided_by_user_id')
    .eq('id', requestId)
    .maybeSingle<OwnRequestRow>();
  // #2840: a failed read is not «no such invitation» (I3).
  if (reqError) {
    console.error('[declineTeamInvite] request read failed', { requestId, reqError });
    return { ok: false, error: 'db_error' };
  }

  // #2358: only an invitation can be declined. A rejected captain row would
  // leave the teammates under a rejected captain; the captain withdraws with
  // «Trekk meg», or hands the captaincy on first.
  if (
    !req ||
    req.user_id !== userId ||
    req.is_team_captain ||
    !req.team_request_id
  ) {
    return { ok: false, error: 'not_found' };
  }
  // A closed row has its answer already: a second «Nei» would tell the captain
  // a second time.
  if (req.status === 'rejected' || req.status === 'withdrawn') {
    return { ok: false, error: 'not_pending' };
  }

  const game = await getGameByShortId(shortId);
  if (!game || game.id !== req.game_id) {
    return { ok: false, error: 'not_found' };
  }
  // #2445: a draft answers like a game that does not exist.
  if (game.status === 'draft') {
    return { ok: false, error: 'not_found' };
  }
  if (game.status !== 'scheduled') {
    return { ok: false, error: 'game_locked' };
  }
  // The team freezes at the deadline, as for every other team write; the
  // organiser makes the last changes.
  if (isSignupClosed(game)) {
    return { ok: false, error: 'signup_closed' };
  }

  const { data: captainReq, error: captainReqError } = await admin
    .from('game_registration_requests')
    .select('user_id, team_name')
    .eq('id', req.team_request_id)
    .maybeSingle<{ user_id: string; team_name: string | null }>();
  if (captainReqError) {
    console.error('[declineTeamInvite] captain read failed', { requestId, captainReqError });
    return { ok: false, error: 'db_error' };
  }

  // In open mode the player is already on the team's roster: remove that row,
  // and only that one. #2223: the roster row goes first, so a failed delete
  // leaves the request untouched and the player can try again.
  let acceptedAt: string | null | undefined;
  if (captainReq) {
    const removed = await deleteTeamRosterRow({
      gameId: game.id,
      captainUserId: captainReq.user_id,
      memberUserId: userId,
      context: 'declineTeamInvite',
    });
    if (!removed.ok) return { ok: false, error: 'db_error' };
    acceptedAt = removed.seat?.accepted_at;
  }

  // #712, #3192: a closed request is not decided again. 0 rows means it closed
  // in the meantime (the captain removed the member, say) → not_pending, and
  // the captain is not told of a no that was never recorded.
  try {
    expectAffected(
      await admin
        .from('game_registration_requests')
        .update({
          status: 'rejected',
          decided_at: new Date().toISOString(),
          decided_by_user_id: userId,
        })
        .eq('id', req.id)
        .in('status', ['pending', 'approved'])
        .select('id'),
      'declineTeamInvite',
    );
  } catch (updateErr) {
    if (updateErr instanceof NoRowsAffectedError) return { ok: false, error: 'not_pending' };
    console.error('[declineTeamInvite] update failed', updateErr);
    return { ok: false, error: 'db_error' };
  }

  // Tell the captain. Best effort.
  if (captainReq) {
    const declinerName = await getCaptainDisplayName(userId);
    await notify({
      userId: captainReq.user_id,
      kind: 'team_member_withdrew',
      payload: {
        game_id: game.id,
        game_short_id: game.short_id,
        game_name: game.name,
        withdrawn_player_name: declinerName,
        team_name: captainReq.team_name ?? req.team_name,
        // #3192: a request that still waits was never a yes, also when the
        // organiser gave the player the seat. Never a guest: they have no account.
        ...(req.status !== 'pending' && hasAcceptedTeamInvite(req, acceptedAt, false) ? {} : { said_no: true }),
      },
    }).catch((err) => console.error('[declineTeamInvite] notify failed', err));
  }

  expireGameCache(game.id);
  return { ok: true };
}
