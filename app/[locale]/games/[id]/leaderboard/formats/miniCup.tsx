import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { canEnterStrokes, isUnknownMiniCupSetup } from '@/lib/games/miniCup';
import { teeShotNames } from '@/lib/games/teeShotNames';
import { holeNumbersForRange } from '@/lib/games/holeScope';
import type { GameForHole } from '@/lib/games/getGameWithPlayers';
import type { TeeGender } from '@/lib/games/teeRating';
import { computeLeaderboard as computeModeResult } from '@/lib/scoring';
import { buildMiniCupContext } from '@/lib/scoring/context/buildMiniCupContext';
import { holeRangeForGame } from '@/lib/scoring/holeSegment';
import { KnockoutLink } from '../../KnockoutLink';
import { sharedPlaceOf } from '../../sharedPlaceOf';
import { MiniCupLiveView, MiniCupResultView } from '../MiniCupView';
import { RoundReportCard } from '../RoundReportCard';
import { renderSideTournamentTabs } from '../sideTournament';
import { UnknownFormatView } from '../UnknownFormatView';

/**
 * The minicup's board (#3199): the four matches while the round is on, and the
 * places when it is finished. A setup this build does not know is said straight
 * out, never drawn as something else.
 */
export async function renderMiniCup(opts: {
  gameId: string;
  game: GameForHole;
  gwp: {
    players: {
      user_id: string;
      team_number: number;
      users: { name: string | null; nickname: string | null } | null;
      course_handicap: number | null;
      raw_course_handicap?: number | null;
      tee_gender: TeeGender;
      submitted_at?: string | null;
      withdrawn_at?: string | null;
    }[];
  };
  rawHolesRows: { hole_number: number; par_mens: number; par_ladies: number; par_juniors: number; stroke_index: number }[];
  rawScoresRows: { user_id: string; hole_number: number; strokes: number | null }[];
  backHref: string;
  courseName: string | null;
  viewerUserId: string;
  /** The public board. It has no way to the whole knockout. */
  publicView: boolean;
  /** #1051: the prizes, under the matches on a finished board. */
  prizeAwardsNode?: ReactNode;
}) {
  const { gameId, game, gwp, rawHolesRows, rawScoresRows, backHref, courseName, viewerUserId, publicView, prizeAwardsNode } = opts;
  if (isUnknownMiniCupSetup(game.game_mode, game.mode_config)) {
    return (
      <UnknownFormatView
        gameName={game.name}
        backHref={backHref}
        setupOnly
        canEnterStrokes={canEnterStrokes(
          game.status,
          gwp.players.find((p) => p.user_id === viewerUserId),
        )}
      />
    );
  }

  const result = computeModeResult(
    buildMiniCupContext({
      gameId,
      modeConfig: game.mode_config,
      players: gwp.players,
      holesRows: rawHolesRows,
      scoresRows: rawScoresRows,
    }),
  );
  if (result.kind !== 'mini_cup') notFound();

  const tc = await getTranslations('leaderboard.common');
  const unknownPlayer = tc('unknownPlayer');
  const names = teeShotNames(gwp.players, unknownPlayer);
  const shared = {
    result,
    gameName: game.name,
    backHref,
    nameOf: (userId: string) => names.get(userId) ?? unknownPlayer,
    knockoutLink: publicView ? null : await KnockoutLink({ gameId, modeConfig: game.mode_config }),
  };
  if (game.status !== 'finished') {
    return <MiniCupLiveView {...shared} anyStrokes={rawScoresRows.some((s) => s.strokes !== null)} />;
  }

  const plays = gwp.players.some((p) => p.user_id === viewerUserId);
  const sharedPlace =
    plays && !publicView ? await sharedPlaceOf({ gameId, modeConfig: game.mode_config, viewerId: viewerUserId }) : null;
  const finished = (inTabs: boolean) => (
    <MiniCupResultView
      {...shared}
      courseName={courseName}
      holeCount={holeNumbersForRange(holeRangeForGame(game)).length}
      viewerUserId={viewerUserId}
      sharedPlace={sharedPlace}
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
