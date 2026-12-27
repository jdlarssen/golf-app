import 'server-only';
import { randomUUID } from 'node:crypto';
import type { Json } from '@/lib/database.types';
import { holeColumns } from '@/lib/games/holeChoice';
import { buildKnockoutBallConfig, type MiniCupTieRule } from '@/lib/games/miniCup';
import { expireGameCache } from '@/lib/games/expireGameCache';
import { joinTeeGenders } from '@/lib/games/joinTeeGenders';
import { stampNewGameModeConfig } from '@/lib/games/modeConfigEdit';
import { notifyRosterInvites } from '@/lib/games/notifyRosterInvites';
import { acceptedAtForActor } from '@/lib/games/participantAcceptance';
import { textGuardError, type TextGuardError } from '@/lib/moderation/textGuardError';
import { FULL_ROUND } from '@/lib/scoring/holeSegment';
import { getAdminClient } from '@/lib/supabase/admin';
import { ballGameName, ballTeeOffs, type RoundPlan } from './roundPlan';
import type { KnockoutRound, KnockoutSize } from './setup';

// One round of a knockout, from the plan to the balls (#3199): the games as
// drafts, their players, and `link_knockout_round` (0289), which ties them
// together and schedules them in one transaction.
//
// A step that fails takes the drafts away again. A ball that is linked is never a
// draft, so what is deleted here is never a part of a knockout.
//
// Written with the service role, for a caller that has checked who is asking and
// who may be added.

export type NewRound = {
  knockout: { id: string; name: string; createdBy: string; size: KnockoutSize; tie: MiniCupTieRule };
  round: KnockoutRound;
  plan: RoundPlan;
  allowancePct: number;
  eveningReminder: boolean;
  /** The one who asks. An admin can set up a round for the one who made the knockout. */
  actorId: string;
  guestIds: ReadonlySet<string>;
  /** What `link_knockout_round` needs besides the balls: `p_knockout` or `p_previous`. */
  link: { p_knockout: Json } | { p_previous: Json };
};

export type LinkRoundResult =
  | { ok: true; gameIds: string[] }
  /** `refusal`: the word 0289 refused with, or `null` for any other failure. */
  | { ok: false; textGuard: TextGuardError | null; refusal: string | null };

export async function linkRound(round: NewRound): Promise<LinkRoundResult> {
  const { knockout, plan } = round;
  const gameIds = plan.balls.map(() => randomUUID());

  const failure = await writeRound(round, gameIds);
  if (!failure) return { ok: true, gameIds };

  const word = refusalWord(failure);
  const textGuard = textGuardError(failure);
  if (!word && !textGuard) {
    console.error('[linkRound] failed', { knockoutId: knockout.id, round: round.round, error: failure });
  }
  // A refusal wrote nothing. A call without an answer can have linked the balls, so
  // that is asked first, and again when a draft was not there to take away.
  const isRefusal = word !== null || textGuard !== null;
  if (!isRefusal && (await areLinked(gameIds))) return { ok: true, gameIds };
  const removed = await removeDrafts(gameIds);
  if (!isRefusal && removed < gameIds.length && (await areLinked(gameIds))) return { ok: true, gameIds };
  return { ok: false, textGuard, refusal: word };
}

/**
 * The invitations, and the pages that show the balls. Neither stops a knockout
 * that is made. `notifyRosterInvites` skips those who have theirs, so a second
 * try only reaches the ones who are missing.
 */
export async function announceBalls(gameIds: readonly string[], actorId: string): Promise<void> {
  const sent = await Promise.allSettled(
    gameIds.map((gameId) => notifyRosterInvites({ gameId, inviterUserId: actorId })),
  );
  sent.forEach((result, i) => {
    if (result.status === 'rejected') {
      console.error('[announceBalls] invitations failed', { gameId: gameIds[i], error: result.reason });
    }
    expireGameCache(gameIds[i]);
  });
}

type WriteError = { message: string; code?: string };

/** The error, or `null`. Something that throws is an error too, so the drafts are always taken away. */
async function writeRound(round: NewRound, gameIds: string[]): Promise<WriteError | null> {
  try {
    return (await writeDrafts(round, gameIds)) ?? (await link(round, gameIds));
  } catch (error) {
    return { message: error instanceof Error ? error.message : String(error) };
  }
}

/** The balls as drafts nobody hears about, with four players on each. The error, or `null`. */
async function writeDrafts(round: NewRound, gameIds: string[]): Promise<WriteError | null> {
  const { knockout, plan } = round;
  const admin = getAdminClient();
  const teeOffs = ballTeeOffs(plan.firstTeeOffAt, plan.intervalMinutes, plan.balls.length);
  const { data: games, error: gamesError } = await admin
    .from('games')
    .insert(
      gameIds.map((id, i) => ({
        id,
        name: ballGameName(knockout.name, round.round, i + 1),
        created_by: knockout.createdBy,
        status: 'draft' as const,
        game_mode: 'mini_cup',
        mode_config: stampNewGameModeConfig(
          buildKnockoutBallConfig({
            bracket: { size: knockout.size, round: round.round, ball: i + 1 },
            tie: knockout.tie,
          }),
        ),
        hcp_allowance_pct: round.allowancePct,
        evening_reminder: round.eveningReminder,
        course_id: plan.courseId,
        tee_box_id: plan.teeBoxId,
        scheduled_tee_off_at: teeOffs[i],
        timezone: plan.timezone,
        ...holeColumns(FULL_ROUND),
        // The draw fills the ball: nobody signs up, waits or comes back next week.
        registration_mode: 'invite_only' as const,
        registration_type: 'solo' as const,
        registration_cap: null,
        signup_deadline: null,
        waitlist_enabled: false,
        repeat_weekly: false,
      })),
    )
    .select('id');
  if (gamesError) return gamesError;
  if (games.length !== gameIds.length) return { message: `${games.length} of ${gameIds.length} games written` };

  // Every ball has the same tee, so the first one answers for all of them.
  const teeGenders = await joinTeeGenders(gameIds[0], plan.balls.flat());
  const now = new Date().toISOString();
  const roster = plan.balls.flatMap((seats, i) =>
    seats.map((userId, seat) => ({
      game_id: gameIds[i],
      user_id: userId,
      team_number: seat + 1,
      flight_number: 1,
      tee_gender: teeGenders[userId],
      course_handicap: null,
      // #1009: a guest cannot answer, so the organiser has.
      accepted_at: round.guestIds.has(userId) ? now : acceptedAtForActor(round.actorId, userId, now),
    })),
  );
  const { data: players, error: playersError } = await admin
    .from('game_players')
    .insert(roster)
    .select('user_id');
  if (playersError) return playersError;
  return players.length === roster.length ? null : { message: `${players.length} of ${roster.length} players written` };
}

async function link(round: NewRound, gameIds: string[]): Promise<WriteError | null> {
  const { data: linked, error } = await getAdminClient().rpc('link_knockout_round', {
    p_knockout_id: round.knockout.id,
    p_round_no: round.round,
    p_game_ids: gameIds,
    ...round.link,
  });
  if (error) return error;
  return linked === gameIds.length ? null : { message: `${linked} of ${gameIds.length} balls linked` };
}

/** `false` also when it cannot be read: a ball that is linked is no draft, so it stands either way. */
async function areLinked(gameIds: string[]): Promise<boolean> {
  const { data, error } = await getAdminClient().from('knockout_balls').select('game_id').in('game_id', gameIds);
  if (error) {
    console.error('[linkRound] could not read whether the balls are linked', { gameIds, error });
    return false;
  }
  return data.length === gameIds.length;
}

/** How many drafts were taken away. The status is part of the question: a linked ball is scheduled. */
async function removeDrafts(gameIds: string[]): Promise<number> {
  const { data, error } = await getAdminClient()
    .from('games')
    .delete()
    .in('id', gameIds)
    .eq('status', 'draft')
    .select('id');
  const removed = data?.length ?? 0;
  if (error || removed < gameIds.length) {
    console.error('[linkRound] not all drafts were taken away', { gameIds, removed, error });
  }
  return removed;
}

/** The word in a refusal from 0289, or `null` when the error is something else. */
export function refusalWord(error: WriteError): string | null {
  return error.code === 'P0001' ? (/^knockout_\w+$/.exec(error.message.trim())?.[0] ?? null) : null;
}
