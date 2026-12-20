import { parseTeamNames } from '@/lib/games/teamNames';
import type { ReactNode } from 'react';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { HeadToHeadResult, type StripCell } from '../HeadToHeadResult';
import type { SoloStrokeplayPlayerInfo } from '../leaderboardTypes';
import { SoloStrokeplayPodium } from '../SoloStrokeplayPodium';
import { LeagueFlightResult } from '../LeagueFlightResult';
import {
  WithdrawnPlayersSection,
  type WithdrawnPlayer,
} from '../WithdrawnPlayersSection';
import { RoundReportCard } from '../RoundReportCard';
import { computeLeaderboard as computeModeResult } from '@/lib/scoring';
import { buildSoloStrokeplayContext } from '@/lib/scoring/context/buildSoloStrokeplayContext';
import { maxHolesPlayed } from '@/lib/scoring/holesPlayed';
import { renderSideTournamentTabs } from '../sideTournament';
import { RevealBruttoView } from '../RevealBruttoView';
import { computeLeaderboard } from '@/lib/leaderboard';
import { countsBackByRulebook, ranksByNetToPar } from '@/lib/scoring/tiebreaker';
import { revealState, shouldHideNetto } from '@/lib/games/visibility';
import { computeLiveBoard } from '@/lib/leaderboard/liveBoard';
import { formatVsPar, headlineUnit } from '@/lib/leaderboard/vsPar';
import { leagueFlightPlayers } from '@/lib/games/finishedResultBadge';
import { formatRevealName } from '@/lib/names/formatRevealName';
import { renderLiveBoard, type LiveBoardFollowOpts } from './liveBoard';
import type { GameForHole } from '@/lib/games/getGameWithPlayers';
import type { TeeGender } from '@/lib/games/teeRating';
import { nobodyWon } from '@/lib/leaderboard/podium';

/**
 * Solo strokeplay-grenen — bygger ScoringContext fra rå-rad-ene, kjører
 * mode-router-en (`computeModeResult`) og velger view per `game.status`
 * og `score_visibility`:
 *
 *   - `score_visibility='reveal'` + `status='active'` → RevealBruttoView:
 *     viser brutto-slag-totaler mens netto-rangeringen skjules til admin
 *     avslutter spillet (issue #801).
 *   - `finished` → SoloStrokeplayPodium: topp 3 podium med konfetti på 1.-plass
 *     og resten av rangeringen collapsed under.
 *   - alt annet (active/scheduled, live-visibility) → Tavla (#2253): den
 *     live tavla med plassendring, siste fem hull og «Din runde»-stripen.
 *
 * Speilet `renderStableford`-pattern for konsistens. Solo strokeplay har
 * `team_size = 1` i `mode_config` (validatoren håndhever), så `teamNumber`
 * sendes som null for å matche scoring-laget sin solo-narrowing.
 *
 * State #3/#3.5-«venterom» er bevisst skipped — slagspill-spillere ser
 * hverandre umiddelbart (samme RLS-policy som stableford og matchplay).
 */
export async function renderSoloStrokeplay(opts: {
  gameId: string;
  game: GameForHole;
  gwp: {
    players: {
      user_id: string;
      team_number: number;
      users: { name: string | null; nickname: string | null } | null;
      course_handicap: number | null;
      tee_gender: TeeGender;
      withdrawn_at: string | null;
      /** #2253: the live board's format line and strip read these. */
      flight_number?: number | null;
      submitted_at?: string | null;
      approved_at?: string | null;
    }[];
  };
  rawHolesRows: { hole_number: number; par_mens: number; par_ladies: number; par_juniors: number; stroke_index: number }[];
  rawScoresRows: { user_id: string; hole_number: number; strokes: number | null }[];
  backHref: string;
  /** #1051: Premieutdeling-kortet, rendret under podiet i finished-footeren. */
  prizeAwardsNode?: ReactNode;
  /** #2253: whose row is «DU» and whose strip the live board shows. */
  viewerUserId?: string;
  /** #2253: spectate/embed — no strip, no «DU». */
  publicView?: boolean;
  /** #2286: the course's name, for the follow page's head. */
  courseName?: string | null;
  /** #2286: the live link's follow choice; only spectate sends it. */
  follow?: LiveBoardFollowOpts;
}) {
  const tc = await getTranslations('leaderboard.common');
  const tModes = await getTranslations('modes');
  const th2h = await getTranslations('leaderboard.h2h');
  const {
    gameId,
    game,
    gwp,
    rawHolesRows,
    rawScoresRows,
    backHref,
    prizeAwardsNode,
    viewerUserId,
    publicView,
    courseName,
    follow,
  } = opts;

  // WD (#386): build withdrawn list for the display section. The ctx-builder
  // does its own WD-filtering of players + scores, so we only need the list
  // for the WithdrawnPlayersSection chrome here.
  const unknownPlayer = tc('unknownPlayer');

  const soloWithdrawn: WithdrawnPlayer[] = gwp.players
    .filter((p) => p.users != null && p.withdrawn_at != null)
    .map((p) => ({
      user_id: p.user_id,
      display_name: p.users!.name ?? unknownPlayer,
    }));

  const holesPlayed = maxHolesPlayed(rawScoresRows);

  // Reveal-modus (issue #801): mens spillet er aktivt og score_visibility='reveal'
  // skjules netto-rangeringen — kun brutto-slag vises. Solo strokeplay har
  // team_number=0 i DB (solo-validatoren), så vi tilordner hvert aktive spillers
  // unike sekvensielle teamNumber for computeLeaderboard fra lib/leaderboard.
  const revSt = revealState(game.score_visibility, game.status);
  if (shouldHideNetto(revSt)) {
    const wdSection = <WithdrawnPlayersSection players={soloWithdrawn} />;
    const withdrawnIdsSet = new Set(
      gwp.players
        .filter((p) => p.withdrawn_at != null)
        .map((p) => p.user_id),
    );
    const bruttoPlayers = gwp.players
      .filter((p) => p.users != null && p.withdrawn_at == null)
      .map((p, idx) => ({
        userId: p.user_id,
        name: p.users!.name ?? unknownPlayer,
        nickname: p.users!.nickname ?? null,
        // Solo: each player is their own «team» (sequential 1-based IDs).
        teamNumber: idx + 1,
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
    const bruttoScores = rawScoresRows
      .filter((s) => !withdrawnIdsSet.has(s.user_id))
      .map((s) => ({
        userId: s.user_id,
        holeNumber: s.hole_number,
        strokes: s.strokes,
      }));
    // #2625: a net-to-par game ranks the brutto preview on brutto to par too,
    // so a player who has played fewer holes is not placed ahead on the sum.
    const ranking = ranksByNetToPar(game.mode_config) ? 'net_to_par' : undefined;
    // #2940: the game's countback, as the engine counts it.
    const countback = countsBackByRulebook(game.mode_config) ? 'rulebook' : undefined;
    const bruttoLines = computeLeaderboard({
      mode: 'brutto',
      players: bruttoPlayers,
      holes: bruttoHoles,
      scores: bruttoScores,
      ranking,
      countback,
    });
    const orderedBrutto = [...bruttoLines].sort((a, b) => a.rank - b.rank);
    return (
      <RevealBruttoView
        teamNames={parseTeamNames(game.team_names)}
        gameId={gameId}
        gameName={game.name}
        teams={orderedBrutto}
        holesPlayed={holesPlayed}
        backHref={backHref}
        ranking={ranking}
        footerSlot={wdSection}
      />
    );
  }

  // Delt context-bygging (epic #496) — samme kilde som «Hull for hull»-flaten
  // (SoloStrokeplayHolesBody), inkl. WD-filtrering, så map-logikken ikke
  // dupliseres.
  const ctx = buildSoloStrokeplayContext({
    gameId,
    modeConfig: game.mode_config,
    players: gwp.players,
    holesRows: rawHolesRows,
    scoresRows: rawScoresRows,
  });

  const result = computeModeResult(ctx);
  // Type-guard mot mode-router-output. Hvis routeren returnerer feil shape
  // faller vi tilbake til notFound() — sikrere enn å rendre tom UI.
  if (result.kind !== 'solo_strokeplay') {
    notFound();
  }

  const playersById = new Map<string, SoloStrokeplayPlayerInfo>();
  for (const p of gwp.players) {
    if (p.users == null) continue;
    playersById.set(p.user_id, {
      name: p.users.name ?? unknownPlayer,
      nickname: p.users.nickname,
    });
  }

  const wdSection = <WithdrawnPlayersSection players={soloWithdrawn} />;

  // Finished → champagne-podium med konfetti. Ved nøyaktig 2 (aktive) spillere
  // er det en duell → head-to-head-kort i stedet for podium (epic #496);
  // slagspill er lavest-vinner, så `lowerWins` inverterer baren + dommen.
  // 1 eller 3+ → SoloStrokeplayPodium som før. Active/scheduled → flat live-view.
  // Med sideturnering (#576) mates samme reveal (duell eller podium) inn som
  // mainContent i LeaderboardTabs — duell-kortet beholdes også med sideturnering
  // på (#589).
  if (game.status === 'finished') {
    const showSide = game.side_tournament_enabled;
    // #1008: AI-rundereferat, komponert FØR wdSection i footerSlot-kjeden.
    // `undefined` (ikke tomt fragment) når ingen report finnes, slik at
    // viewene forblir byte-identiske med før-#1008.
    const reportSection = game.round_report ? (
      <RoundReportCard text={game.round_report} />
    ) : null;
    // mainContent: ligaflight (ingen plass), duell-kort (2 spillere) eller podium. Tar `chromeless`
    // så samme reveal kan rendres frittstående ELLER inni sideturnerings-fanen.
    // #2712, #2850: the players of a league flight, drawn without a place, or null.
    const leaguePlayers = leagueFlightPlayers(result.players, game.league_round_id != null);
    let mainContent: (chromeless: boolean, footerSlot?: ReactNode) => ReactNode;
    if (leaguePlayers) {
      // #2712, #2850 (owner 12.11): a league flight has no place and no win,
      // alone or with others, so «Godkjent» and every player's score stand
      // where the duel or the podium would. This comes BEFORE the duel branch.
      // The figure is the podium's own.
      const toPar = headlineUnit(result.ranking) === 'toPar';
      const tSolo = await getTranslations('leaderboard.soloStrokeplay');
      const subtitle = tSolo('podiumSubtitle', { holes: holesPlayed });
      const rows = leaguePlayers.map((pl) => {
        const info = playersById.get(pl.userId);
        return {
          userId: pl.userId,
          name: info ? formatRevealName(info.name, info.nickname) : tc('unknownPlayerFull'),
          scoreText: toPar ? formatVsPar(pl.netToPar) : String(pl.totalNetStrokes),
          scoreLabel: toPar ? tc('vsParLabel') : tc('slagLabel'),
        };
      });
      mainContent = (chromeless, footerSlot) => (
        <LeagueFlightResult
          gameName={game.name}
          rows={rows}
          subtitle={subtitle}
          backHref={backHref}
          chromeless={chromeless}
          footerSlot={footerSlot}
        />
      );
    } else if (result.players.length === 2) {
      // Stabil rekkefølge etter game_players (ikke rank), så fargene følger
      // spiller-identitet — ikke hvem som vant.
      const order = gwp.players.map((p) => p.user_id);
      const [a, b] = [...result.players].sort(
        (x, y) => order.indexOf(x.userId) - order.indexOf(y.userId),
      );
      // #2253: a game ranked on net to par shows that number («−1», «E»);
      // the bar still reads the plain number, lowest wins either way.
      const toPar = headlineUnit(result.ranking) === 'toPar';
      const sideFor = (pl: typeof a) => {
        const info = playersById.get(pl.userId);
        return {
          userId: pl.userId,
          name: info?.name ?? unknownPlayer,
          nickname: info?.nickname ?? null,
          score: toPar ? (pl.netToPar ?? 0) : pl.totalNetStrokes,
          ...(toPar ? { scoreLabel: formatVsPar(pl.netToPar) } : {}),
          subLabel: th2h('subLabelGross', { gross: pl.totalGrossStrokes }),
        };
      };
      const strip: StripCell[] = result.holes.map((h): StripCell => {
        if (h.bestUserIds.length === 1) {
          if (h.bestUserIds[0] === a.userId) return 'a';
          if (h.bestUserIds[0] === b.userId) return 'b';
          return 'unplayed';
        }
        if (h.bestUserIds.length > 1) return 'halved';
        return 'unplayed';
      });
      // Lavest netto vinner; rank fanger tie-break-cascaden. Tie iff begge
      // deler rank.
      const winnerUserId =
        a.rank === b.rank ? null : a.rank < b.rank ? a.userId : b.userId;
      mainContent = (chromeless, footerSlot) => (
        <HeadToHeadResult
          nobodyWon={nobodyWon(result)}
          gameId={gameId}
          gameName={game.name}
          formatLabel={`${tModes('solo_strokeplay')} · ${tc('netto')}`}
          unitLabel={toPar ? tc('vsParLabel') : tc('slagLabel')}
          lowerWins
          sideA={sideFor(a)}
          sideB={sideFor(b)}
          winnerUserId={winnerUserId}
          strip={strip}
          backHref={backHref}
          chromeless={chromeless}
          footerSlot={footerSlot}
        />
      );
    } else {
      mainContent = (chromeless, footerSlot) => (
        <SoloStrokeplayPodium
          gameId={gameId}
          gameName={game.name}
          result={result}
          playersById={playersById}
          holesPlayed={holesPlayed}
          backHref={backHref}
          chromeless={chromeless}
          footerSlot={footerSlot}
        />
      );
    }
    if (showSide) {
      return renderSideTournamentTabs({
        gameId,
        game,
        gwp,
        rawHolesRows,
        rawScoresRows,
        backHref,
        mainContent: mainContent(
          true,
          <>
            {prizeAwardsNode}
            {reportSection}
            {wdSection}
          </>,
        ),
        teamGrouping: 'solo',
      });
    }
    return mainContent(
      false,
      <>
        {prizeAwardsNode}
        {reportSection}
        {wdSection}
      </>,
    );
  }

  // #2253: live solo strokeplay → Tavla. The finished and reveal branches
  // have returned above, so null here is a bug.
  const board = computeLiveBoard({
    gameId,
    game,
    players: gwp.players,
    holesRows: rawHolesRows,
    scoresRows: rawScoresRows,
  });
  if (!board) notFound();
  return renderLiveBoard({
    gameId,
    game,
    players: gwp.players,
    board,
    holesRows: rawHolesRows,
    scoresRows: rawScoresRows,
    backHref,
    footerSlot: wdSection,
    viewerUserId,
    publicView,
    testId: 'strokeplay-leaderboard',
    courseName,
    follow,
  });
}
