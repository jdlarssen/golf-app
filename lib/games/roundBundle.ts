import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';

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

/**
 * The round a match is played and finished with, or `null` for a game that is
 * finished on its own. A match left behind by a finished round is one of those.
 */
export async function openRoundOf(
  client: SupabaseClient<Database>,
  game: BundleLinks,
): Promise<string | null> {
  if (!game.source_game_id) return null;
  const { data, error } = await client.from('games').select('status').eq('id', game.source_game_id).maybeSingle();
  if (error) throw error;
  return data && data.status !== 'finished' ? game.source_game_id : null;
}

/**
 * True for a match whose round has not started. The two «Start runden nå»
 * buttons ask; the cron and the round's own start (`startDerivedGames`) do not.
 */
export async function waitsForItsRound(admin: SupabaseClient<Database>, gameId: string): Promise<boolean> {
  const match = await admin.from('games').select('source_game_id').eq('id', gameId).maybeSingle();
  if (match.error) throw match.error;
  if (!match.data?.source_game_id) return false;
  const round = await admin.from('games').select('status').eq('id', match.data.source_game_id).maybeSingle();
  if (round.error) throw round.error;
  return round.data?.status === 'draft' || round.data?.status === 'scheduled';
}
