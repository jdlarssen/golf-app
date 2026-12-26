// #3174: et planlagt spill som ikke startes herfra, og som ikke skal telle ned.
//
// Samme regler som serveren (`startBlockReason` og `roundBeforeStart`): cupen er
// avsluttet, et trekk har avgjort spillet eller venter på et valg, eller matchen
// venter på runden den leser.
import { isNotStartedCupMatch } from '../../../../lib/cup/cupWithdrawalOutcome';
import { finishedCupBlocksPlay } from '../../../../lib/cup/finishedCup';
import { decidedByWithdrawal, withdrawalStop } from '../../../../lib/games/startBlockReason';
import type { GameBundle } from '../data/gameBundle';

export type StartState = 'cup_finished' | 'play_on_pending' | 'decided_by_withdrawal' | 'waits_for_round';

/** `null`: spillet kan startes, eller bundelen vet det ikke (en eldre bundel, en feilet lesing). */
export function startStateOf({
  game,
  players,
  sourceRound,
}: Pick<GameBundle, 'game' | 'players' | 'sourceRound'>): StartState | null {
  if (game.status !== 'scheduled') return null;
  if (finishedCupBlocksPlay(game.cupStatus)) return 'cup_finished';
  const stopped = withdrawalStop(
    { ...game, isRoundCard: game.isRoundCard === true, roster: players },
    game.cupStatus,
    sourceRound?.status,
  );
  if (stopped) return stopped;
  if (!sourceRound || !isNotStartedCupMatch(sourceRound.status)) return null;
  return decidedByWithdrawal({ ...sourceRound, tournamentId: game.tournamentId }) ? null : 'waits_for_round';
}
