import { holeRangeForGame, holesForRange } from '@/lib/scoring/holeSegment';
import { PERSONALLY_SCORED_CUP_GAME_MODES, type CupPerformanceGame } from './computeCupAwards';
import { computeCupMatchDisplayResult } from './cupMatchDisplayResult';
import { foldTeamScoreRows } from '@/lib/scoring/context/foldTeamRows';
import { cardModeOf, rowModeOf, teamBallOnHole, type GameMode } from '@/lib/scoring/modes/types';
import { toCupMatchGameMode } from './cupMatchGameMode';
import { formatSideLabel, matchSides, type CupNamedPlayerRow } from './cupRoster';
import {
  isPlayOnChoicePending,
  readWithdrawalPlayOn,
  resolveCupMatchWithdrawal,
} from './cupWithdrawalOutcome';
import { undecidedHoles } from './undecidedMatches';
import type { CupMatchInput } from './computeCupLeaderboard';
import type { MatchSubmissionStatus } from './matchSubmissionStatus';

/**
 * Bygger ÉN cup-kamps leaderboard-input + (når modusen tillater det) dens
 * prestasjons-input (#1522, utdrag fra `getCupSnapshot`s game-loop). Ren
 * funksjon: kalleren har alt hentet radene, gruppert dem per spill og løst opp
 * host→avledet-scorene; her er det kun utledning.
 */

export type CupMatchPlayerRow = CupNamedPlayerRow & {
  course_handicap: number | null;
  /** #2997: the unrounded course handicap frozen at start; null = not frozen. */
  raw_course_handicap?: number | null;
  /** `game_players.withdrawn_at` — input til konvoluttregelen (#1814). */
  withdrawn_at: string | null;
  /** Teen spilleren spiller fra — «dro ned mest» leser hennes eget par. */
  tee_gender?: string | null;
};

/** Ett banehull; `parByGender` (par per tee) når kalleren har den. */
type CourseHole = {
  number: number;
  par: number;
  strokeIndex: number;
  parByGender?: { mens: number; ladies: number; juniors: number };
};

export type CupMatchScoreRow = {
  user_id: string;
  hole_number: number;
  strokes: number | null;
};

export type CupMatchGameRow = {
  id: string;
  status: CupMatchInput['status'];
  game_mode: string;
  mode_config: unknown;
  tournament_match_label: string | null;
  hole_from: number;
  hole_to: number;
  source_game_id: string | null;
  score_visibility: string;
  /** #1814: 30-minutters-fristen konvoluttregelen måler trekket mot. */
  scheduled_tee_off_at: string | null;
  /**
   * #2202: who generated the match. The cup page links a non-admin to
   * `/games/[id]` only when they own or play the match.
   */
  created_by?: string | null;
  /** #3174: rundekortet, scorekortet kampene leser. Ingen kamp selv. */
  is_round_card?: boolean;
  /** #3174: kampens egne poeng; `null` = cupens. */
  cup_win_points?: number | null;
  cup_tie_points?: number | null;
};

export type CupMatchEntryInput = {
  game: CupMatchGameRow;
  /** Kampens egne spillerrader. */
  players: readonly CupMatchPlayerRow[];
  /**
   * Scorene kampen skal leses mot. En AVLEDET kamp (#1441 D3) eier aldri egne
   * scores — kalleren har allerede slått opp `source_game_id ?? id`.
   */
  scores: readonly CupMatchScoreRow[];
  /** Banens hull, USEGMENTERT — segmentfiltreringen skjer her. */
  courseHoles: ReadonlyArray<CourseHole>;
  /** Fra `computeSubmissionStatusByGame` (#1488 K4 — avledet arver host). */
  submission: MatchSubmissionStatus;
  /**
   * #3174: kampen har ikke startet, og blir aldri spilt (`neverPlayedMatches`).
   * Da er arrangørens valg borte.
   */
  neverPlayed?: boolean;
  unknownLabel: string;
};

export type CupMatchEntry = {
  match: CupMatchInput;
  /** `null` når spillet ikke kvalifiserer til «dro ned mest» (#1508). */
  performance: CupPerformanceGame | null;
};

/**
 * #1508: prestasjons-input for «dro ned mest»-kåringen. To filtre, begge
 * nødvendige:
 *   - Kun modi med personlig føring (PERSONALLY_SCORED_CUP_GAME_MODES) —
 *     foursomes-familien fører lagball og kan aldri attribuere individuell
 *     prestasjon. Et rundekort (#3174) er også personlig føring: det bærer alle
 *     slagene i en bygget runde, og kampene på det er avledede.
 *   - Kun HOST-spill: en avledet match (#1441 D3) eier ingen egne scores,
 *     den leser host-ens. Uten dette filteret ville splittet cup-dag telt
 *     det samme scoresettet to ganger.
 */
function buildPerformanceGame(
  input: CupMatchEntryInput,
  holes: ReadonlyArray<CourseHole>,
): CupPerformanceGame | null {
  const { game } = input;
  if (game.source_game_id != null) return null;
  const personal =
    game.is_round_card || (PERSONALLY_SCORED_CUP_GAME_MODES as readonly string[]).includes(game.game_mode);
  if (!personal) return null;
  // #3174: lagball-hullene på et rundekort er lagets slag. Bare hullene med egen
  // ball teller, både i slag og i par.
  const mode = cardModeOf(game.game_mode as GameMode, game.mode_config);
  const ownBall = (hole: number) => teamBallOnHole(mode, hole) === null;
  const ownHoles = holes.filter((h) => ownBall(h.number));

  return {
    gameId: game.id,
    holes: ownHoles.map((h) => ({
      number: h.number,
      par: h.par,
      strokeIndex: h.strokeIndex,
      ...(h.parByGender ? { parByGender: h.parByGender } : {}),
    })),
    players: input.players.map((p) => ({
      userId: p.user_id,
      courseHandicap: p.course_handicap ?? 0,
      teeGender: p.tee_gender ?? null,
    })),
    scores: input.scores.filter((s) => ownBall(s.hole_number)).map((s) => ({
      userId: s.user_id,
      holeNumber: s.hole_number,
      strokes: s.strokes,
    })),
  };
}

export function buildCupMatchEntry(input: CupMatchEntryInput): CupMatchEntry {
  const { game, players, scores, unknownLabel } = input;

  // #1441/#3174: bare hullene kampen teller.
  const holes = holesForRange(input.courseHoles, holeRangeForGame(game));

  // Per side: alle spillere med team_number 1 eller 2. Singles har 1 per side,
  // lag-format (fourball/foursomes/greensome/chapman/gruesome/best_ball) har 2.
  const side1Players = players.filter((p) => p.team_number === 1);
  const side2Players = players.filter((p) => p.team_number === 2);

  // `mode_config` — `allowance_pct` for matchplay-familiens lag-format,
  // `team_strokes_override` KUN meningsfullt for greensome (D10).
  // Best-ball-hosten (D4/D11) har IKKE `allowance_pct` her (#1539/#1551):
  // dens allowance bor på `games.hcp_allowance_pct` og er alt anvendt i det
  // frosne banehandicapet, slik at kampens egen tavle og cup-poenget regner
  // med samme tall. Se `lib/cup/cupMatchAllowance.ts`.
  // `match_strokes`: forskjellen til den laveste i en ny singel- eller
  // four-ball-match (revisjonen 20.11, #2997). `par_strokes`: tilleggsslag
  // for høyest par i en ny match (#2941).
  const modeConfig = (game.mode_config ?? null) as {
    allowance_pct?: number;
    team_strokes_override?: { team1: number; team2: number };
    match_strokes?: 'difference';
    par_strokes?: 'difference';
  } | null;

  // #1814: er kampen avgjort ved trekk? Utledes hver gang, aldri lagret —
  // «angre trekk» er derfor bare å nulle `withdrawn_at`. Regelen selv bor i
  // `cupWithdrawalOutcome.ts`; her plumbes kun input og output.
  const ruleInput = {
    status: game.status,
    gameMode: game.game_mode,
    scheduledTeeOffAt: game.scheduled_tee_off_at,
    playOn: readWithdrawalPlayOn(game.mode_config),
    players: [...side1Players, ...side2Players].map((p) => ({
      userId: p.user_id,
      side: p.team_number as 1 | 2,
      withdrawnAt: p.withdrawn_at,
    })),
  };
  const withdrawal = resolveCupMatchWithdrawal(ruleInput);

  // #1814 (E4): kampen er avgjort NÅ, men den trenger ikke være det — hadde
  // arrangøren sagt «makkeren spiller alene», ville den blitt spilt. Så lenge
  // ingen har tatt valget (nøkkelen mangler helt), venter det på arrangøren, og
  // `CupManagement` maser om det.
  // #1967: the rule lives in `isPlayOnChoicePending`, so the waiting room asks
  // exactly the same question.
  const playOnChoicePending =
    !input.neverPlayed && isPlayOnChoicePending(ruleInput, game.mode_config);

  // Kampen SKAL spilles, men står én mot to fordi arrangøren valgte det (E4).
  // Kortet må si hvorfor — ellers ser en fourball med tre navn ut som en feil.
  //
  // Merk at scoring-inputen under IKKE lukes for trukne rader. Den trukne har
  // ingen scores (hen ble flagget før kampen startet), og `bestBallForHole`
  // hopper over en ball uten gross — lag-besten blir makkerens egen ball
  // uansett. Å luke her ville dessuten brutt E3: en FERDIG best-ball-kamp der
  // noen soft-trakk seg midtveis (#386, best_ball er i `supportsWithdrawal`)
  // ville falt til én spiller per side, og `computeCupBestBallAward` krever
  // eksakt to — cup-poenget hadde forsvunnet fra en kamp som alt er spilt.
  const soloSide = ([side1Players, side2Players] as const).find(
    (side) =>
      side.some((p) => p.withdrawn_at != null) &&
      side.some((p) => p.withdrawn_at == null),
  );
  const soloPlayOn =
    withdrawal === null && readWithdrawalPlayOn(game.mode_config) && soloSide
      ? {
          partnerName: formatSideLabel(
            soloSide.filter((p) => p.withdrawn_at == null),
            unknownLabel,
          ),
        }
      : null;

  // #2997: a new four-ball match gives the strokes from the lowest in the
  // match, and the match's own board leaves a withdrawn player out
  // (`buildUniformContext`). The cup point does the same, or the two find a
  // different lowest. Four-ball has no withdrawal mid-round
  // (`supportsWithdrawal`), so the withdrawn player has no scores to lose, and
  // the engine accepts one player against two (#1814). Every other format
  // keeps the rows, for the reason above.
  const scoringSide = (side: typeof side1Players) =>
    (game.game_mode === 'fourball_matchplay' ? side.filter((p) => p.withdrawn_at == null) : side).map(
      (p) => ({
        userId: p.user_id,
        courseHandicap: p.course_handicap ?? 0,
        rawCourseHandicap: p.raw_course_handicap ?? null,
        // #2941: the tee, for the extra strokes on a higher par.
        teeGender: p.tee_gender ?? null,
      }),
    );
  // #2067: a captain who deleted the account mid-round has the team's holes on
  // two rows, and on a round card so has one whose withdrawal was undone (#3174).
  // The engine reads the captain's, so they are folded onto it.
  const teamRows = foldTeamScoreRows({
    roster: players,
    rows: scores,
    mode: rowModeOf(game.game_mode as GameMode, game.source_game_id !== null),
    onto: 'teamCaptain',
  });
  const resultInput = {
    gameId: game.id,
    gameMode: game.game_mode,
    status: game.status,
    scoreVisibility: game.score_visibility,
    modeConfig,
    side1: scoringSide(side1Players),
    side2: scoringSide(side2Players),
    holes,
    scores: teamRows.map((s) => ({
      userId: s.user_id,
      holeNumber: s.hole_number,
      gross: s.strokes,
    })),
  };
  const result = computeCupMatchDisplayResult(resultInput);
  const started = game.status === 'active' || game.status === 'finished';

  return {
    match: {
      gameId: game.id,
      matchLabel: game.tournament_match_label,
      holes: holeRangeForGame(game),
      // Navn-label per side: singles bruker enkelt-navn, lag-format (fourball/
      // foursomes/greensome/chapman/gruesome) joiner med «/». Defensiv: tom
      // side rendres som `unknownLabel` via formatSideLabel.
      team1PlayerName: formatSideLabel(side1Players, unknownLabel),
      team2PlayerName: formatSideLabel(side2Players, unknownLabel),
      sides: matchSides(players),
      gameMode: toCupMatchGameMode(game.game_mode),
      status: game.status,
      result,
      undecidedHoles:
        started && !game.is_round_card
          ? undecidedHoles({
              ...resultInput,
              // The partner who plays on alone had one withdrawal, before the start.
              withdrawnDuringMatch: (input.submission.withdrawnPlayers ?? 0) > (soloPlayOn ? 1 : 0),
            })
          : null,
      sourceGameId: game.source_game_id,
      createdBy: game.created_by ?? null,
      // #1502/#1488 (K4/K5): «Scorekort levert» + helt-trukket-flagget.
      allScorecardsSubmitted: input.submission.allScorecardsSubmitted,
      allPlayersWithdrawn: input.submission.allPlayersWithdrawn,
      // #1497: spiller-ID-ene per side, slik at per-spiller-regnskapet
      // (computeCupPlayerPoints) kan kreditere hver spiller på siden hele
      // sidens kamppoeng.
      team1UserIds: side1Players.map((p) => p.user_id),
      team2UserIds: side2Players.map((p) => p.user_id),
      // #1814: begge null når kampen skal spilles som normalt.
      withdrawal,
      soloPlayOn,
      playOnChoicePending,
      // #3174: `null` = cupens verdi (`resolveMatchPoints`).
      winPoints: game.cup_win_points ?? null,
      tiePoints: game.cup_tie_points ?? null,
      isRoundCard: game.is_round_card ?? false,
      neverPlayed: input.neverPlayed ?? false,
    },
    performance: buildPerformanceGame(input, holes),
  };
}
