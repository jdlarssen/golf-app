import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import { chunks } from '@/lib/stats/chunks';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import { isRoundMatchType } from './roundBuild';
import type { SavedRound, SavedRoundMatch } from './roundDraft';

type Player = { userId: string; team: 1 | 2 };

/**
 * The round the cup already has (#3174), as the setup screen needs it: the
 * groups by their scorecards, and the matches that read them. `null` when no
 * round is built. The caller has checked that the reader runs the cup, so this
 * takes the admin client: a co-organiser does not see games another one made.
 */
export async function loadSavedRound(
  admin: SupabaseClient<Database>,
  tournamentId: string,
): Promise<SavedRound | null> {
  const games = await selectAllRows(
    (from, to) =>
      admin
        .from('games')
        .select(
          'id, status, is_round_card, source_game_id, game_mode, mode_config, hcp_allowance_pct, hole_from, hole_to, cup_win_points, cup_tie_points',
        )
        .eq('tournament_id', tournamentId)
        .order('created_at')
        .order('id')
        .range(from, to),
    'loadSavedRound games',
  );
  const cards = games.filter((g) => g.is_round_card);
  if (cards.length === 0) return null;
  const cardIds = new Set(cards.map((c) => c.id));
  const matches = games.filter((g) => g.source_game_id !== null && cardIds.has(g.source_game_id));

  const playersByGame = new Map<string, Player[]>();
  const pages = await Promise.all(
    chunks([...cards, ...matches].map((g) => g.id)).map((ids) =>
      admin
        .from('game_players')
        .select('game_id, user_id, team_number')
        .in('game_id', ids)
        .order('user_id'),
    ),
  );
  for (const page of pages) {
    if (page.error) throw page.error;
    for (const row of page.data) {
      if (row.team_number !== 1 && row.team_number !== 2) continue;
      const list = playersByGame.get(row.game_id) ?? [];
      list.push({ userId: row.user_id, team: row.team_number });
      playersByGame.set(row.game_id, list);
    }
  }
  const side = (gameId: string, team: 1 | 2) =>
    (playersByGame.get(gameId) ?? []).filter((p) => p.team === team).map((p) => p.userId);

  return {
    cardIds: cards.map((c) => c.id),
    started: cards.some((c) => c.status !== 'scheduled'),
    groups: cards.map((card) => ({
      team1: side(card.id, 1),
      team2: side(card.id, 2),
      matches: matches.flatMap((game): SavedRoundMatch[] => {
        if (game.source_game_id !== card.id || !isRoundMatchType(game.game_mode)) return [];
        // The share has one home per type (`cupMatchAllowance`).
        const config = game.mode_config as { allowance_pct?: number } | null;
        return [
          {
            type: game.game_mode,
            holes: holeRangeForGame(game),
            winPoints: game.cup_win_points === null ? null : Number(game.cup_win_points),
            tiePoints: game.cup_tie_points === null ? null : Number(game.cup_tie_points),
            allowancePct: config?.allowance_pct ?? game.hcp_allowance_pct,
            side1: side(game.id, 1),
            side2: side(game.id, 2),
          },
        ];
      }),
    })),
  };
}
