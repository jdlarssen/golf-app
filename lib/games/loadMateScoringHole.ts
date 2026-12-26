import 'server-only';
import { cardModeOf } from '@/lib/scoring/modes/types';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import type { GameWithPlayers } from './getGameWithPlayers';
import { holeNumbersForRange } from './holeScope';
import { mateScoringHole, openMates } from './mateScoringHole';

/**
 * The hole «Før for de andre» opens for a withdrawn player, or null when nobody
 * in the group has an open card.
 *
 * The caller must know that `userId` plays in the game. The read uses the admin
 * client because the scores policy hides mates' strokes in some flights, as in
 * `loadFlightDeliveryCards`; the answer is only a hole number. If the read
 * fails, the button opens the first hole: a wrong hole is one tap to correct.
 */
export async function loadMateScoringHole(
  { game, players }: Pick<GameWithPlayers, 'game' | 'players'>,
  userId: string,
): Promise<number | null> {
  const me = players.find((p) => p.user_id === userId);
  if (!me || game.status !== 'active') return null;
  const mates = openMates(game.game_mode, players, me);
  if (mates.length === 0) return null;

  const holes = holeNumbersForRange(holeRangeForGame(game));
  // Where the team shares a ball, a teammate may hold the row.
  const teams = new Set(mates.map((m) => m.team_number).filter((n) => n != null));
  const ids = players
    .filter((p) => mates.includes(p) || (p.team_number != null && teams.has(p.team_number)))
    .map((p) => p.user_id);
  try {
    const rows = await selectAllRows(
      (from, to) =>
        getAdminClient()
          .from('scores')
          .select('user_id, hole_number')
          .eq('game_id', game.id)
          .in('user_id', ids)
          .not('strokes', 'is', null)
          .order('id')
          .range(from, to),
      'loadMateScoringHole',
    );
    return mateScoringHole({
      mates,
      players,
      cardMode: cardModeOf(game.game_mode, game.mode_config),
      rows: rows.map((r) => ({ userId: r.user_id, holeNumber: r.hole_number })),
      holes,
      startType: game.start_type,
    });
  } catch (error) {
    console.error('[loadMateScoringHole]', error);
    return holes[0];
  }
}
