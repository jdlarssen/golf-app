// #3174: er spillet scorekortet til en gruppe i en cup? Appens inngang til den
// delte regelen, som også svarer ja når cupen er slettet og flagget er borte.
import { isGroupScorecard } from '../../../../lib/games/groupScorecard';
import type { GameMode } from '../../../../lib/scoring/modes/types';
import type { BundleGame } from '../data/gameBundle';

export function isGroupCard(game: Pick<BundleGame, 'isRoundCard' | 'gameMode' | 'modeConfig'>): boolean {
  return isGroupScorecard({
    is_round_card: game.isRoundCard,
    game_mode: game.gameMode as GameMode,
    mode_config: game.modeConfig,
  });
}
