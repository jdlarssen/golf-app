import 'server-only';
import { cache } from 'react';
import { playerShortName } from '@/lib/names/playerName';
import { buildModeResultForGame, type GameForScoring } from '@/lib/scoring/buildModeResultForGame';
import type { GameMode } from '@/lib/scoring/modes/types';
import { getAdminClient } from '@/lib/supabase/admin';
import { selectAllRows } from '@/lib/supabase/selectAllRows';
import { missingChoices, type MissingChoices } from './missingChoices';

/**
 * `missingChoices` for a page: the holes, and the short name of each wolf.
 * `null` when none are missing and when a read failed. We then say nothing, and
 * the page the note stands on still opens.
 *
 * Reads with the admin client, because an organiser who does not play sees no
 * choices through RLS: an empty list there would say that every hole lacks one.
 * The page has checked the caller before it asks.
 */
export const readMissingChoices = cache(
  async (
    gameId: string,
    gameMode: GameMode,
  ): Promise<{ missing: MissingChoices; names: ReadonlyMap<string, string | null> } | null> => {
    if (gameMode !== 'wolf' && gameMode !== 'bingo_bango_bongo') return null;
    try {
      const admin = getAdminClient();
      const { data: game, error } = await admin
        .from('games')
        .select('id, game_mode, mode_config, course_id, hole_from, hole_to, source_game_id')
        .eq('id', gameId)
        .single<GameForScoring>();
      if (error) throw error;

      const [result, scores] = await Promise.all([
        buildModeResultForGame(admin, game),
        selectAllRows(
          (from, to) =>
            admin.from('scores').select('hole_number, strokes').eq('game_id', gameId).order('id').range(from, to),
          'readMissingChoices scores',
        ),
      ]);
      const missing = missingChoices(
        result,
        scores.map((s) => ({ holeNumber: s.hole_number, strokes: s.strokes })),
      );
      if (missing === null) return null;

      const names = new Map<string, string | null>();
      if (missing.kind === 'wolf') {
        const { data: players, error: playersError } = await admin
          .from('game_players')
          .select('user_id, users!game_players_user_id_fkey(name, nickname)')
          .eq('game_id', gameId);
        if (playersError) throw playersError;
        for (const p of players) {
          const others = players.filter((o) => o !== p).map((o) => o.users?.name ?? null);
          names.set(p.user_id, p.users ? playerShortName(p.users, others) : null);
        }
      }
      return { missing, names };
    } catch (err) {
      console.error('[readMissingChoices] read failed', err);
      return null;
    }
  },
);
