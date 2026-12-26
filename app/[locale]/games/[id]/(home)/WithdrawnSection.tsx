import type { GameWithPlayers } from '@/lib/games/getGameWithPlayers';
import { loadMateScoringHole } from '@/lib/games/loadMateScoringHole';
import { softWithdrawOpen } from '@/lib/games/softWithdrawRule';
import { cardModeOf } from '@/lib/scoring/modes/types';
import { WithdrawnBanner } from './WithdrawnBanner';

/** The withdrawn notice with what it needs read: streamed, like the CTA it replaces. */
export async function WithdrawnSection({
  gwp,
  userId,
  selfWithdrawn,
}: {
  gwp: GameWithPlayers;
  userId: string;
  selfWithdrawn: boolean;
}) {
  const { game } = gwp;
  return (
    <WithdrawnBanner
      gameId={game.id}
      selfWithdrawn={selfWithdrawn}
      canUndo={softWithdrawOpen({ status: game.status, mode: cardModeOf(game.game_mode, game.mode_config) })}
      mateHole={await loadMateScoringHole(gwp, userId)}
    />
  );
}
