import { parseTeamNames, teamDisplayName } from '@/lib/games/teamNames';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import {
  FourballMatchplayView,
  type FourballPlayerInfo,
} from '../FourballMatchplayView';
import { computeLeaderboard as computeModeResult } from '@/lib/scoring';
import { buildUniformContext } from '@/lib/scoring/context/buildUniformContext';
import { getResultReadClient } from '../leaderboardContext';
import { renderMatchplaySideSection } from '../sideTournament';
import { RoundReportCard } from '../RoundReportCard';
import { RevealHiddenView } from '../RevealHiddenView';
import { revealState, shouldHideNetto } from '@/lib/games/visibility';
import type { GameForHole } from '@/lib/games/getGameWithPlayers';
import type { TeeGender } from '@/lib/games/teeRating';

/**
 * Fourball matchplay-grenen (issue #217). Speiler `renderMatchplay`-pattern
 * tett — bygger ScoringContext, kjører mode-router-en, og rendrer
 * `FourballMatchplayView` med både live- og finished-state håndtert av
 * komponenten selv.
 *
 * Forskjell fra singles: vi henter `team_1_name`/`team_2_name` fra det
 * koblede `tournaments`-rad-et når matchen er en del av et cup
 * (`games.tournament_id !== null`). Når matchen ikke er cup-koblet (i
 * fremtiden vil fri-fourball støttes) brukes generisk «Lag 1»/«Lag 2».
 *
 * Fetch-en er en slim direkte query — `getGameWithPlayers` cache-er ikke
 * tournament-radet (cross-game fan-out problem) og tournament-navn endrer
 * seg sjelden, så vi henter direkte med et minimum av cost.
 */
export async function renderFourballMatchplay(opts: {
  gameId: string;
  game: GameForHole;
  gwp: {
    players: {
      user_id: string;
      team_number: number;
      users: { name: string | null; nickname: string | null } | null;
      course_handicap: number | null;
      /** #2997: read by the engine (`ScoringPlayer.rawCourseHandicap`). */
      raw_course_handicap?: number | null;
      tee_gender: TeeGender;
      withdrawn_at: string | null;
    }[];
  };
  rawHolesRows: { hole_number: number; par_mens: number; par_ladies: number; par_juniors: number; stroke_index: number }[];
  rawScoresRows: { user_id: string; hole_number: number; strokes: number | null }[];
  backHref: string;
}) {
  const tc = await getTranslations('leaderboard.common');
  const { gameId, game, gwp, rawHolesRows, rawScoresRows, backHref } = opts;

  // Reveal-modus (issue #801, tightened for #1441 D12): se matchplay.tsx.
  const revSt = revealState(game.score_visibility, game.status);
  if (shouldHideNetto(revSt)) {
    return <RevealHiddenView gameId={gameId} gameName={game.name} backHref={backHref} />;
  }

  // #1958: the shared builder drops withdrawn players and their scores, the
  // same rule the result summary applies, so the live board agrees with it.
  const ctx = buildUniformContext({
    gameId,
    gameMode: 'fourball_matchplay',
    modeConfig: game.mode_config,
    sourceGameId: game.source_game_id,
    // Fourball-validatoren håndhever team_number ∈ {1, 2} med 2+2-fordeling.
    // #844: the column is still nullable in prod, so null collapses to 0 here.
    players: gwp.players.map((p) => ({ ...p, team_number: p.team_number ?? 0 })),
    holesRows: rawHolesRows,
    scoresRows: rawScoresRows,
  });

  const result = computeModeResult(ctx);
  if (result.kind !== 'fourball_matchplay') {
    notFound();
  }

  const unknownPlayer = tc('unknownPlayer');
  const playerInfo: Record<string, FourballPlayerInfo> = {};
  for (const p of gwp.players) {
    if (p.users == null) continue;
    playerInfo[p.user_id] = {
      name: p.users.name ?? unknownPlayer,
      nickname: p.users.nickname,
      courseHandicap: p.course_handicap ?? 0,
    };
  }

  // Cup-aware lag-labels: hvis games.tournament_id er satt, hent
  // team_1_name/team_2_name fra tournaments-radet. Ellers fall tilbake til
  // generisk «Lag 1» / «Lag 2». Slim direkte query — cache hits sjelden
  // siden tournament-radet ikke endres ofte.
  // #2479: outside a cup the sides can carry the names the organiser gave them.
  const teamNames = parseTeamNames(game.team_names);
  let side1Label = teamDisplayName(teamNames, 1, (n) => tc('teamLabel', { number: n }));
  let side2Label = teamDisplayName(teamNames, 2, (n) => tc('teamLabel', { number: n }));
  // #1542: se foursomesMatchplay — samme lese-regel, samme lagnavn-felle.
  const supabase = await getResultReadClient(game);
  const { data: tournamentLink } = await supabase
    .from('games')
    .select('tournament_id')
    .eq('id', gameId)
    .single<{ tournament_id: string | null }>();
  if (tournamentLink?.tournament_id) {
    const { data: tournament } = await supabase
      .from('tournaments')
      .select('team_1_name, team_2_name')
      .eq('id', tournamentLink.tournament_id)
      .single<{ team_1_name: string; team_2_name: string }>();
    if (tournament) {
      side1Label = tournament.team_1_name;
      side2Label = tournament.team_2_name;
    }
  }

  const sideTournamentSection = await renderMatchplaySideSection({
    gameId,
    game,
    gwp,
    rawHolesRows,
    rawScoresRows,
  });

  // #1008: report only ever exists once the game is finished, but gate on
  // status explicitly too — the report must never show mid-match.
  const roundReportSection =
    game.status === 'finished' && game.round_report ? (
      <RoundReportCard text={game.round_report} />
    ) : null;

  return (
    <FourballMatchplayView
      gameId={gameId}
      gameName={game.name}
      result={result}
      playerInfo={playerInfo}
      side1Label={side1Label}
      side2Label={side2Label}
      gameStatus={game.status}
      backHref={backHref}
      sideTournamentSection={sideTournamentSection}
      roundReportSection={roundReportSection}
    />
  );
}
