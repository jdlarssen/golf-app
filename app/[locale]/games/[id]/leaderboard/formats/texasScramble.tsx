import { parseTeamNames } from '@/lib/games/teamNames';
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { TexasScramblePodium, type TexasScramblePlayerInfo } from '../TexasScramblePodium';
import { renderTeamLiveBoard } from './teamLiveBoard';
import { computeLeaderboard as computeModeResult } from '@/lib/scoring';
import { buildUniformContext } from '@/lib/scoring/context/buildUniformContext';
import { foldTeamScoreRows } from '@/lib/scoring/context/foldTeamRows';
import { maxHolesPlayed } from '@/lib/scoring/holesPlayed';
import { renderSideTournamentTabs } from '../sideTournament';
import { RoundReportCard } from '../RoundReportCard';
import { RevealBruttoView } from '../RevealBruttoView';
import { computeLeaderboard } from '@/lib/leaderboard';
import { countsBackByRulebook, ranksByNetToPar } from '@/lib/scoring/tiebreaker';
import { withCaptainFirst } from '@/lib/games/teamCaptain';
import { revealState, shouldHideNetto } from '@/lib/games/visibility';
import type { GameForHole } from '@/lib/games/getGameWithPlayers';
import type { TeeGender } from '@/lib/games/teeRating';

/**
 * Texas scramble-grenen (issue #44) — bygger ScoringContext fra rå-rad-ene,
 * kjører mode-router-en (`computeModeResult`) og velger view per `game.status`
 * og `score_visibility`:
 *
 *   - `score_visibility='reveal'` + `status='active'` → RevealBruttoView:
 *     viser brutto-slag-totaler per lag mens netto-rangeringen skjules til
 *     admin avslutter spillet (issue #801).
 *   - `finished` → TexasScramblePodium: topp 3 lag på podiet med konfetti
 *     på 1.-plass og resten av rangeringen collapsed under.
 *   - alt annet (active/scheduled, live-visibility) → lagtavla (#2316,
 *     `renderTeamLiveBoard`): plass, «Lag N», initialer, plassendring, de fem
 *     siste hullene og stripa «Laget ditt».
 *
 * Speilet `renderSoloStrokeplay`-pattern for konsistens. Texas har
 * `team_size: 2 | 3 | 4` i mode_config og `team_number` per spiller — vi
 * videresender team_number til scoring-laget, og scoring-laget grupperer
 * og velger kaptein lex-min.
 *
 * Ambrose og Florida ruter gjennom denne funksjonen via isScrambleFamily —
 * reveal-modus dekker dermed alle tre scramble-variantene.
 *
 * State #3/#3.5-«venterom» bevisst skipped — alle lag-medlemmer ser hverandre
 * umiddelbart (samme RLS-policy som stableford/matchplay/solo-strokeplay).
 */
export async function renderTexasScramble(opts: {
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
      /** #2316: the live board's strip reads these. */
      flight_number?: number | null;
      submitted_at?: string | null;
      approved_at?: string | null;
    }[];
  };
  rawHolesRows: { hole_number: number; par_mens: number; par_ladies: number; par_juniors: number; stroke_index: number }[];
  rawScoresRows: { user_id: string; hole_number: number; strokes: number | null }[];
  backHref: string;
  /** Format-label for sub-tittel i view + podium. Gjennomgis fra MODE_LABELS[game.game_mode]. */
  formatLabel?: string;
  /** #1051/#1119: Premieutdeling-kortet, rendret under podiet i finished-footeren. */
  prizeAwardsNode?: ReactNode;
  /** #2316: whose team is «Ditt lag» and whose strip the live board shows. */
  viewerUserId?: string;
  /** #2316: spectate/embed — no strip, no «Ditt lag». */
  publicView?: boolean;
}) {
  const tc = await getTranslations('leaderboard.common');
  const {
    gameId,
    game,
    gwp,
    rawHolesRows,
    rawScoresRows,
    backHref,
    formatLabel,
    prizeAwardsNode,
    viewerUserId,
    publicView,
  } = opts;

  // Reveal-modus (issue #801): mens spillet er aktivt og score_visibility='reveal'
  // skjules netto-rangeringen — kun brutto-slag per lag vises. Texas scramble
  // (og Ambrose/Florida som ruter gjennom hit) har reelle team_number-verdier,
  // så vi videresender dem direkte til computeLeaderboard fra lib/leaderboard.
  const revSt = revealState(game.score_visibility, game.status);
  if (shouldHideNetto(revSt)) {
    const unknownPlayerForReveal = tc('unknownPlayer');
    // #1958: this branch bypasses the context builder, so it drops withdrawn
    // players and their scores itself — same shape as stableford.tsx.
    const bruttoPlayers = gwp.players
      .filter((p) => p.users != null && p.withdrawn_at == null)
      .map((p) => ({
        userId: p.user_id,
        name: p.users!.name ?? unknownPlayerForReveal,
        nickname: p.users!.nickname ?? null,
        teamNumber: p.team_number ?? 0,
        courseHandicap: p.course_handicap ?? 0,
        teeGender: p.tee_gender,
      }));
    const bruttoHoles = rawHolesRows.map((h) => ({
      holeNumber: h.hole_number,
      par: h.par_mens,
      parByGender: {
        mens: h.par_mens,
        ladies: h.par_ladies,
        juniors: h.par_juniors,
      },
      strokeIndex: h.stroke_index,
    }));
    const withdrawnIdsSet = new Set(
      gwp.players
        .filter((p) => p.withdrawn_at != null)
        .map((p) => p.user_id),
    );
    // #2067: a captain who deleted their account mid-round is withdrawn but
    // still holds the team's entered holes. Fold them onto the team's row owner
    // first, so the withdrawn filter only drops what no longer counts.
    const bruttoScores = foldTeamScoreRows({
      roster: gwp.players,
      rows: rawScoresRows,
      mode: game.game_mode,
    })
      .filter((s) => !withdrawnIdsSet.has(s.user_id))
      .map((s) => ({
        userId: s.user_id,
        holeNumber: s.hole_number,
        strokes: s.strokes,
      }));
    // #2625: a net-to-par game ranks the brutto preview on brutto to par too.
    const ranking = ranksByNetToPar(game.mode_config) ? 'net_to_par' : undefined;
    // #2940: the game's countback, as the engine counts it.
    const countback = countsBackByRulebook(game.mode_config) ? 'rulebook' : undefined;
    // The aggregator takes a team's par from its first member; the engine uses
    // the captain's, so the captain goes first (#2625, mixed tees).
    const bruttoLines = computeLeaderboard({
      mode: 'brutto',
      players: withCaptainFirst(bruttoPlayers),
      holes: bruttoHoles,
      scores: bruttoScores,
      ranking,
      countback,
    });
    const orderedBrutto = [...bruttoLines].sort((a, b) => a.rank - b.rank);
    const holesPlayedForReveal = new Set(rawScoresRows.map((s) => s.hole_number)).size;
    return (
      <RevealBruttoView
        teamNames={parseTeamNames(game.team_names)}
        gameId={gameId}
        gameName={game.name}
        teams={orderedBrutto}
        holesPlayed={holesPlayedForReveal}
        backHref={backHref}
        ranking={ranking}
      />
    );
  }

  // #2316: active and scheduled games get the team board; it builds its own
  // context. Finished games go on to the podium below.
  if (game.status !== 'finished') {
    return renderTeamLiveBoard({
      gameId,
      game,
      players: gwp.players,
      holesRows: rawHolesRows,
      scoresRows: rawScoresRows,
      backHref,
      viewerUserId,
      publicView,
    });
  }

  // #1958: the shared builder drops withdrawn players and their scores, the
  // same rule the result summary applies, so the live board agrees with it.
  const ctx = buildUniformContext({
    gameId,
    gameMode: game.game_mode,
    modeConfig: game.mode_config,
    sourceGameId: game.source_game_id,
    // Texas-validatoren håndhever team_number ≥ 1. Defensive fallback til
    // 0 (som scoring-laget filtrerer bort) hvis kolonnen mot formodning er
    // null (#844) — bedre å hoppe over enn å kaste her.
    players: gwp.players.map((p) => ({ ...p, team_number: p.team_number ?? 0 })),
    holesRows: rawHolesRows,
    scoresRows: rawScoresRows,
  });

  const result = computeModeResult(ctx);
  // Type-guard mot mode-router-output. Hvis routeren returnerer feil shape
  // faller vi tilbake til notFound() — sikrere enn å rendre tom UI.
  if (result.kind !== 'texas_scramble') {
    notFound();
  }

  const unknownPlayer = tc('unknownPlayer');
  // #2067: counted from the context's rows, not the raw ones — they are what
  // the board shows (withdrawn players out, a withdrawn captain's entered holes
  // folded in), so the label never claims more holes than a team has.
  const holesPlayed = maxHolesPlayed(
    ctx.scores.map((s) => ({
      user_id: s.userId,
      hole_number: s.holeNumber,
      strokes: s.gross,
    })),
  );
  const playersById = new Map<string, TexasScramblePlayerInfo>();
  for (const p of gwp.players) {
    if (p.users == null) continue;
    playersById.set(p.user_id, {
      name: p.users.name ?? unknownPlayer,
      nickname: p.users.nickname,
    });
  }

  // Finished → TexasScramblePodium. Med sideturnering (#576): podiet pakkes
  // som chromeless mainContent i en LeaderboardTabs-veksler med side-fanen.
  // Lag-format → 'byTeamNumber' så lag-aggregerte sidekategorier gjelder.
  // Finished (every other status returned the team board above).
  // #1008: AI-rundereferat, komponert i footerSlot (ingen wdSection her —
  // Texas scramble sporer ikke trukne spillere separat i denne grenen).
  const reportSection = game.round_report ? (
    <RoundReportCard text={game.round_report} />
  ) : null;
  const podium = (chromeless: boolean) => (
    <TexasScramblePodium
      teamNames={parseTeamNames(game.team_names)}
      gameId={gameId}
      gameName={game.name}
      result={result}
      playersById={playersById}
      holesPlayed={holesPlayed}
      backHref={backHref}
      formatLabel={formatLabel}
      chromeless={chromeless}
      footerSlot={<>{prizeAwardsNode}{reportSection}</>}
    />
  );
  if (game.side_tournament_enabled) {
    return renderSideTournamentTabs({
      gameId,
      game,
      gwp,
      rawHolesRows,
      rawScoresRows,
      backHref,
      mainContent: podium(true),
      teamGrouping: 'byTeamNumber',
    });
  }
  return podium(false);
}
