import { APP_SETUP_ONLY_FORMATS } from '@/lib/formats/formatVisibility';

/**
 * Can this round be set up again in the web wizard, as «Revansje?» (#1007) and
 * «Som sist» (#2446) do? A finished round that is neither a cup match nor a
 * league round, in a format the web can set up (#3199).
 */
export function offersRematch(game: {
  status: string;
  tournament_id: string | null;
  league_round_id: string | null;
  game_mode: string;
}): boolean {
  return (
    game.status === 'finished' &&
    !game.tournament_id &&
    !game.league_round_id &&
    !APP_SETUP_ONLY_FORMATS.has(game.game_mode)
  );
}
