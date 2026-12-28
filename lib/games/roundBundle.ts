import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { isNotStartedCupMatch } from '@/lib/cup/cupWithdrawalOutcome';
import { finishedCupBlocksPlay } from '@/lib/cup/finishedCup';
import { decidedByWithdrawal, withdrawalStop } from './startBlockReason';
import { startsWithoutRound } from './startsWithoutRound';

/**
 * #3174: a round and the matches that read its strokes (`games.source_game_id`)
 * are one bundle: a cup group's scorecard with its matches, and the first round
 * of a «Splittet cup-dag» with the second. Start time, course, tee, players,
 * start and deletion change for the whole bundle, or the change is refused with
 * a sentence (`admin.game.errors.<code>`) that says where it is made.
 */
export const ROUND_BUNDLE_CODES = [
  'round_card_locked',
  'derived_match_locked',
  'bundle_host_locked',
  'card_time_in_setup',
  'finished_cup_time',
] as const;

export type BundleLinks = { is_round_card?: boolean | null; source_game_id?: string | null };

/** Why this game is not changed on its own, or `null` for a game that is. */
export function bundleLock(game: BundleLinks): 'round_card_locked' | 'derived_match_locked' | null {
  if (game.is_round_card) return 'round_card_locked';
  return game.source_game_id ? 'derived_match_locked' : null;
}

/** For `.catch`: a read that failed is no answer. The caller says so and writes nothing. */
export function readFailed(err: unknown): undefined {
  console.error('[roundBundle] read failed', err);
}

/** The games that read this game's strokes. */
export async function matchIdsOn(client: SupabaseClient<Database>, gameId: string): Promise<string[]> {
  const { data, error } = await client.from('games').select('id').eq('source_game_id', gameId);
  if (error) throw error;
  return (data ?? []).map((row) => row.id);
}

/** Does another game read this game's strokes? */
export async function hasMatchesOnIt(client: SupabaseClient<Database>, gameId: string): Promise<boolean> {
  return (await matchIdsOn(client, gameId)).length > 0;
}

/**
 * Is this game a round with matches on it, or one of the matches? Then nobody
 * is added to or taken off this game alone: the row would stand on one of them
 * and not on the rest. A player leaves through a withdrawal in the cup.
 */
export async function inBundle(
  client: SupabaseClient<Database>,
  gameId: string,
  game: BundleLinks & { tournament_id?: string | null },
): Promise<boolean> {
  return bundleLock(game) !== null || (game.tournament_id != null && (await hasMatchesOnIt(client, gameId)));
}

/**
 * Is this player kept on the game until it starts? The organiser swaps the
 * players of a cup match on the cup. An admin may also remove one, but not from
 * a bundle. The exception is a player who stands on the game and is in no match
 * (a signup, #3174): no withdrawal in the cup reaches that row, and the game can
 * not start with it. `admin` is the service-role client: the
 * matches may belong to somebody else.
 */
export async function removalLocked(
  admin: SupabaseClient<Database>,
  gameId: string,
  game: BundleLinks & { tournament_id: string | null },
  userId: string,
  isAdmin: boolean,
): Promise<boolean> {
  if (game.tournament_id == null) return false;
  if (isAdmin && !(await inBundle(admin, gameId, game))) return false;
  return !(await playersOutsideMatches(admin, gameId, game)).has(userId);
}

/**
 * The players on a cup game who are in no match. On a round that matches read,
 * the players are those on side 1 or 2 (as in `cupWithdrawalContext`) and those
 * on a match that reads it. On any other match, everybody with a team is: one
 * the organiser moved to team 3 must be moved back, for without that player the
 * match can not start. `rows` spares the read when the caller has the roster.
 */
export async function playersOutsideMatches(
  admin: SupabaseClient<Database>,
  gameId: string,
  game: BundleLinks,
  rows?: readonly { user_id: string; team_number: number | null }[],
): Promise<Set<string>> {
  let roster = rows;
  if (!roster) {
    const read = await admin.from('game_players').select('user_id, team_number').eq('game_id', gameId);
    if (read.error) throw read.error;
    roster = read.data ?? [];
  }
  // The scorecard is not a match, so a side on it says nothing.
  const playsHere = (team: number | null, sides: number) => !game.is_round_card && team !== null && team <= sides;
  if (roster.every((row) => playsHere(row.team_number, 2))) return new Set();
  const matchIds = await matchIdsOn(admin, gameId);
  const played =
    matchIds.length > 0
      ? await admin.from('game_players').select('user_id').in('game_id', matchIds)
      : { data: [], error: null };
  if (played.error) throw played.error;
  const inMatch = new Set((played.data ?? []).map((row) => row.user_id));
  const sides = matchIds.length > 0 ? 2 : Infinity;
  return new Set(
    roster.filter((row) => !playsHere(row.team_number, sides) && !inMatch.has(row.user_id)).map((row) => row.user_id),
  );
}

/**
 * Why the start time of a cup round can not be changed on the round, or `null`.
 * While the cup is a draft its setup writes the time on every scheduled match
 * (`saveCupPlanCore`). In a finished cup the time stays: a withdrawal is judged
 * by it, and the result is final.
 */
export function cupTimeLock(game: {
  tournaments?: { status: string } | null;
}): 'card_time_in_setup' | 'finished_cup_time' | null {
  if (game.tournaments?.status === 'draft') return 'card_time_in_setup';
  return game.tournaments?.status === 'finished' ? 'finished_cup_time' : null;
}

export async function roundStatus(client: SupabaseClient<Database>, roundId: string | null | undefined): Promise<string | null> {
  if (!roundId) return null;
  const { data, error } = await client.from('games').select('status').eq('id', roundId).maybeSingle();
  if (error) throw error;
  return data?.status ?? null;
}

/**
 * The round a match is played and finished with, or `null` for a game that is
 * finished on its own: also a match whose round is finished, or never started
 * (a withdrawal had decided it).
 */
export async function openRoundOf(client: SupabaseClient<Database>, game: BundleLinks): Promise<string | null> {
  return (await roundStatus(client, game.source_game_id)) === 'active' ? (game.source_game_id ?? null) : null;
}

/**
 * A row on a match with what the round says about the player: the match is
 * delivered on the round it reads, and its own rows never carry a delivery.
 * Withdrawn on either is out of the match. One rule for the finish and for the
 * cup's own check (`computeSubmissionStatusByGame`).
 */
export function rowOnRound<T extends { withdrawn_at: string | null }>(row: T, onRound?: Partial<T>): T {
  return { ...row, ...onRound, withdrawn_at: row.withdrawn_at ?? onRound?.withdrawn_at ?? null };
}

/** The players of a game with the deliveries that count for them. */
export async function withRoundDeliveries<T extends { user_id: string; withdrawn_at: string | null }>(
  client: SupabaseClient<Database>,
  game: BundleLinks,
  players: readonly T[],
): Promise<T[]> {
  if (!game.source_game_id) return [...players];
  const { data, error } = await client
    .from('game_players')
    .select('user_id, submitted_at, submitted_by_user_id, marker_user_id, approved_at, withdrawn_at')
    .eq('game_id', game.source_game_id);
  if (error) throw error;
  const delivered = new Map((data ?? []).map((row) => [row.user_id, row]));
  return players.map((row) => rowOnRound<T>(row, delivered.get(row.user_id) as Partial<T> | undefined));
}

/**
 * Why a finished game is not opened again on its own, or `null`: a finished cup
 * stands (#2214), and a match is opened with its round, when that is finished.
 * The cup comes first, because the round is not opened in it either.
 */
export async function reopenBlock(
  client: SupabaseClient<Database>,
  game: BundleLinks & { tournament?: { status: string } | null },
): Promise<'cup_finished' | 'reopen_round' | null> {
  if (finishedCupBlocksPlay(game.tournament?.status)) return 'cup_finished';
  return (await roundStatus(client, game.source_game_id)) === 'finished' ? 'reopen_round' : null;
}

/** What `decidedBeforeStart` reads. */
export const DECIDED_COLUMNS =
  'status, game_mode, mode_config, is_round_card, tournament_id, scheduled_tee_off_at, game_players(user_id, team_number, withdrawn_at)' as const;

export type DecidedRow = Pick<
  Database['public']['Tables']['games']['Row'],
  'status' | 'game_mode' | 'mode_config' | 'is_round_card' | 'tournament_id' | 'scheduled_tee_off_at'
> & { game_players: { user_id: string; team_number: number | null; withdrawn_at: string | null }[] };

/** Did a withdrawal decide the game before it started? Then it never starts. */
export function decidedBeforeStart(game: DecidedRow): boolean {
  return isNotStartedCupMatch(game.status) && decidedByWithdrawal(withdrawalGame(game));
}

const withdrawalGame = (game: DecidedRow) => ({
  gameMode: game.game_mode,
  modeConfig: game.mode_config,
  isRoundCard: game.is_round_card,
  tournamentId: game.tournament_id,
  scheduledTeeOffAt: game.scheduled_tee_off_at,
  roster: game.game_players.map((p) => ({ userId: p.user_id, teamNumber: p.team_number, withdrawnAt: p.withdrawn_at })),
});

/**
 * The round a match reads, before it starts. `planned`: it has not started.
 * `waits`: the match waits for it. The two differ when a withdrawal decided the
 * round: it never starts, so its matches are started on their own. `leaves`: the
 * match then starts without the round, and keeps its own strokes: the round was
 * a match, and not the group's scorecard.
 */
export async function roundBeforeStart(
  client: SupabaseClient<Database>,
  roundId: string | null | undefined,
): Promise<{ status: string | null; planned: boolean; waits: boolean; leaves: boolean }> {
  if (!roundId) return { status: null, planned: false, waits: false, leaves: false };
  const { data, error } = await client.from('games').select(DECIDED_COLUMNS).eq('id', roundId).maybeSingle();
  if (error) throw error;
  const status = data?.status ?? null;
  if (!data || !isNotStartedCupMatch(data.status)) return { status, planned: false, waits: false, leaves: false };
  const decided = decidedBeforeStart(data);
  return { status, planned: true, waits: !decided, leaves: decided && !data.is_round_card };
}

/**
 * How a start by hand treats this game: `waits` for the round it reads, is started
 * `without_round`, or is a `round` of its own. `roundBeforeStart` is the one home
 * of the rule on the server: the start itself (`waits_for_round`), the two «Start
 * runden nå» buttons and `scheduledDoors` all ask it.
 */
export async function startByHand(
  admin: SupabaseClient<Database>,
  gameId: string,
): Promise<'waits' | 'without_round' | 'round'> {
  const { data, error } = await admin.from('games').select('source_game_id').eq('id', gameId).maybeSingle();
  if (error) throw error;
  if (!data?.source_game_id) return 'round';
  return (await roundBeforeStart(admin, data.source_game_id)).waits ? 'waits' : 'without_round';
}

/** Does this match wait for the round it reads? */
export async function waitsForItsRound(admin: SupabaseClient<Database>, gameId: string): Promise<boolean> {
  return (await startByHand(admin, gameId)) === 'waits';
}

/**
 * What can be done with a scheduled game now: start it by hand, and set its
 * start time. `closed`: why it is not started, or `null`. `alone`: it is a match
 * started without its round.
 */
export type ScheduledDoors = {
  start: boolean;
  time: boolean;
  closed: 'cup_finished' | NonNullable<ReturnType<typeof withdrawalStop>> | null;
  alone: ReturnType<typeof startsWithoutRound>;
};

export async function scheduledDoors(admin: SupabaseClient<Database>, gameId: string): Promise<ScheduledDoors> {
  const { data, error } = await admin
    .from('games')
    .select(`source_game_id, tournaments(status), ${DECIDED_COLUMNS}`)
    .eq('id', gameId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return { start: true, time: true, closed: null, alone: null };
  const { status, planned, waits } = await roundBeforeStart(admin, data.source_game_id);
  // A game in a finished cup is not started (#2214). A match left behind by its
  // round has no time of its own to set.
  const closed = finishedCupBlocksPlay(data.tournaments?.status)
    ? 'cup_finished'
    : isNotStartedCupMatch(data.status)
      ? withdrawalStop(withdrawalGame(data), data.tournaments?.status, status)
      : null;
  const time = cupTimeLock(data) === null && (planned || !data.source_game_id);
  const start = !waits && !closed;
  return { start, time, closed, alone: startsWithoutRound({ canStart: start, sourceGameId: data.source_game_id, roundStatus: status }) };
}
