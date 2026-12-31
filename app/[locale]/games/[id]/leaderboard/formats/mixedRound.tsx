import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { GameForHole } from '@/lib/games/getGameWithPlayers';
import { holeNumbersForRange } from '@/lib/games/holeScope';
import { isUnknownMixedRoundSetup } from '@/lib/games/mixedRound';
import { teeShotNames } from '@/lib/games/teeShotNames';
import { computeLeaderboard as computeModeResult } from '@/lib/scoring';
import { buildMixedRoundContext } from '@/lib/scoring/context/buildMixedRoundContext';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import { MixedRoundHiddenView, MixedRoundLiveView, MixedRoundResultView } from '../MixedRoundView';
import { RoundReportCard } from '../RoundReportCard';
import { renderSideTournamentTabs } from '../sideTournament';
import { UnknownFormatView } from '../UnknownFormatView';

type MiniCupArgs = Parameters<typeof import('./miniCup').renderMiniCup>[0];

/**
 * The board of Byttelag (#3209): the four places and where the points came from.
 * The page, the spectator page and the embed all come here; the last two have no
 * viewer.
 */
export async function renderMixedRound(
  opts: Omit<MiniCupArgs, 'gwp' | 'publicView'> & {
    game: GameForHole;
    gwp: { players: (MiniCupArgs['gwp']['players'][number] & { withdrawn_at: string | null })[] };
    prizeAwardsNode?: ReactNode;
  },
) {
  const { gameId, game, gwp, rawHolesRows, rawScoresRows, backHref, courseName, viewerUserId, prizeAwardsNode } = opts;
  if (isUnknownMixedRoundSetup(game.game_mode, game.mode_config)) {
    return <UnknownFormatView gameName={game.name} backHref={backHref} setupOnly />;
  }
  if (game.score_visibility === 'reveal' && game.status !== 'finished') {
    return <MixedRoundHiddenView gameName={game.name} backHref={backHref} />;
  }

  const result = computeModeResult(
    buildMixedRoundContext({
      gameId,
      modeConfig: game.mode_config,
      players: gwp.players,
      holesRows: rawHolesRows,
      scoresRows: rawScoresRows,
    }),
  );
  if (result.kind !== 'mixed_round') notFound();

  const tc = await getTranslations('leaderboard.common');
  const unknownPlayer = tc('unknownPlayer');
  const names = teeShotNames(gwp.players, unknownPlayer);
  const shared = {
    result,
    gameName: game.name,
    courseName,
    backHref,
    nameOf: (userId: string) => names.get(userId) ?? unknownPlayer,
    viewerUserId,
    anyStrokes: rawScoresRows.some((s) => s.strokes !== null),
  };
  if (game.status !== 'finished') return <MixedRoundLiveView {...shared} />;

  const finished = (inTabs: boolean) => (
    <MixedRoundResultView
      {...shared}
      holeCount={holeNumbersForRange(holeRangeForGame(game)).length}
      inTabs={inTabs}
      footerSlot={
        <>
          {prizeAwardsNode}
          {game.round_report ? <RoundReportCard text={game.round_report} /> : null}
        </>
      }
    />
  );
  if (!game.side_tournament_enabled) return finished(false);
  return renderSideTournamentTabs({
    gameId,
    game,
    gwp,
    rawHolesRows,
    rawScoresRows,
    backHref,
    mainContent: finished(true),
    teamGrouping: 'solo',
  });
}
