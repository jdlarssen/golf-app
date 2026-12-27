// #3174: er spillet scorekortet til en gruppe i en cup? Appens inngang til den
// delte regelen, som også svarer ja når cupen er slettet og flagget er borte.
import { isGroupScorecard, resultPlace } from '../../../../lib/games/groupScorecard';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { BundleGame } from '../data/gameBundle';

type CardGame = Pick<BundleGame, 'isRoundCard' | 'gameMode' | 'modeConfig'>;

const asRow = (game: CardGame) => ({
  is_round_card: game.isRoundCard,
  game_mode: game.gameMode as GameMode,
  mode_config: game.modeConfig,
});

export function isGroupCard(game: CardGame): boolean {
  return isGroupScorecard(asRow(game));
}

/** Hvor spillerne leser resultatet når runden er avsluttet. Samme regel som nettet. */
export function resultPlaceOf(game: CardGame & Pick<BundleGame, 'tournamentId'>): ReturnType<typeof resultPlace> {
  return resultPlace({ ...asRow(game), tournament_id: game.tournamentId });
}
