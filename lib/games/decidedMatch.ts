import 'server-only';
import { buildModeResultForGame, type GameForScoring } from '@/lib/scoring/buildModeResultForGame';
import { isMatchplayFamily } from '@/lib/scoring/modes/types';
import type { getAdminClient } from '@/lib/supabase/admin';
import { withdrawalOfGameRow } from '@/lib/cup/cupWithdrawalOutcome';
import { DECIDED_COLUMNS, type DecidedRow } from './roundBundle';

/** A match that reads its strokes from another game (`source_game_id`), and who is in it. */
export type ReadingMatch = GameForScoring & DecidedRow & { source_game_id: string };

/** A game that may be over with holes left. */
type MaybeDecidedGame = GameForScoring & { is_round_card: boolean };

/**
 * The matches that read each of these round cards, in one lookup for all of them. Other
 * games need no answer, so they ask for nothing. `null` when the read fails: then nobody
 * knows, and `isDecidedGame` says no for a round card.
 */
export async function matchesReading(
  admin: ReturnType<typeof getAdminClient>,
  games: readonly { id: string; is_round_card: boolean }[],
): Promise<Map<string, ReadingMatch[]> | null> {
  const ids = games.filter((game) => game.is_round_card).map((game) => game.id);
  const byGame = new Map<string, ReadingMatch[]>();
  if (ids.length === 0) return byGame;
  const { data, error } = await admin
    .from('games')
    .select(`id, course_id, hole_from, hole_to, source_game_id, ${DECIDED_COLUMNS}`)
    .in('source_game_id', ids)
    .order('id')
    .returns<ReadingMatch[]>();
  if (error) {
    console.error('[matchesReading] could not read the matches of the round', error);
    return null;
  }
  for (const match of data ?? []) {
    byGame.set(match.source_game_id, [...(byGame.get(match.source_game_id) ?? []), match]);
  }
  return byGame;
}

/**
 * Is this game over, however many holes are left? A match is when it has a winner (or is
 * halved). A round card is when every match that reads it is, and every player on it is in
 * at least one. A match that a withdrawal decided before the start counts as decided too,
 * though the engine has no result for it, but not while the organiser can still let the
 * partner play alone. Everything else needs the full card. So does the best ball that
 * hosts the singles of a split cup day: it is a cup match itself, and its total counts
 * all the holes.
 *
 * One home for the finish pages, the organiser's reminder (`remindUnsubmitted`) and the
 * one that goes by itself (`runDeliveryReminderSweepForGame`).
 *
 * `playerIds`: who is still on the card. `matches`: from `matchesReading`, used for a
 * round card only.
 */
export async function isDecidedGame(
  admin: ReturnType<typeof getAdminClient>,
  game: MaybeDecidedGame,
  playerIds: readonly string[],
  matches: readonly ReadingMatch[] | null,
): Promise<boolean> {
  if (!game.is_round_card) return isDecidedMatch(admin, game);
  if (matches === null || matches.length === 0) return false;
  const inMatch = new Set(
    matches.flatMap((match) => match.game_players.filter((p) => p.withdrawn_at === null).map((p) => p.user_id)),
  );
  if (!playerIds.every((id) => inMatch.has(id))) return false;
  for (const match of matches) {
    const withdrawal = withdrawalOfGameRow(match, match.game_players);
    if (withdrawal ? withdrawal.playOnPending : !(await isDecidedMatch(admin, match))) return false;
  }
  return true;
}

/** «No» when the result cannot be read: the reminder and the holes still work without it. */
async function isDecidedMatch(admin: ReturnType<typeof getAdminClient>, game: GameForScoring): Promise<boolean> {
  if (!isMatchplayFamily(game.game_mode)) return false;
  try {
    const result = await buildModeResultForGame(admin, game);
    return result !== null && 'result' in result && result.result !== null;
  } catch (error) {
    console.error('[isDecidedMatch] could not read the result of the match', error);
    return false;
  }
}
