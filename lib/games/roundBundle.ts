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
] as const;

export type BundleLinks = { is_round_card?: boolean | null; source_game_id?: string | null };

/** Why this game is not changed on its own, or `null` for a game that is. */
export function bundleLock(game: BundleLinks): 'round_card_locked' | 'derived_match_locked' | null {
  if (game.is_round_card) return 'round_card_locked';
  return game.source_game_id ? 'derived_match_locked' : null;
}

/** Does another game read this game's strokes? */
export async function hasMatchesOnIt(client: SupabaseClient<Database>, gameId: string): Promise<boolean> {
  const { data, error } = await client.from('games').select('id').eq('source_game_id', gameId).limit(1);
  if (error) throw error;
  return (data ?? []).length > 0;
}

/**
 * The start time of a bundle has one home at a time: the cup's setup writes it
 * on every scheduled game while the cup is a draft (`saveCupPlanCore`), «Flytt
 * runden» after.
 */
export async function timeInCupSetup(
  client: SupabaseClient<Database>,
  gameId: string,
  game: BundleLinks & { tournaments?: { status: string } | null },
): Promise<boolean> {
  if (game.tournaments?.status !== 'draft') return false;
  return game.is_round_card === true || (await hasMatchesOnIt(client, gameId));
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
