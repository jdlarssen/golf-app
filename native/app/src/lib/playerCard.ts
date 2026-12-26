// #3113: kortet til én spiller i spillet, regnet ett sted.
//
// Utregningen sto i `Scorecard.tsx`. Nå kaller både eget kort og kortet til en
// annen spiller etter runden (`RoundCard.tsx`) denne funksjonen, med kortets
// eier som `ownerId`. Da sier kortet til Kari det samme som Kari så på sitt
// eget kort, og det er det samme tavla regner fra.
//
// Ingen ny regel her: radene er `buildScorecardRows`, halvdelene og summene
// den delte `buildScorecardGrid`, og handicapdelen `scorecardHandicapPart`.
// Funksjonen setter dem sammen for eieren i stedet for for seeren.
import type { GameStatus } from '../../../../lib/games/status';
import { deliveryCoversWholeTeam } from '../../../../lib/games/teamDelivery';
import { revealState, shouldHideNetto, type ScoreVisibility } from '../../../../lib/games/visibility';
import { effectiveHcpAllowancePct, effectiveHcpMaxStrokes } from '../../../../lib/games/hcpAllowance';
import { playerStrokeHandicap } from '../../../../lib/scoring/allocatedStrokes';
import type { NetPercentRow } from '../../../../lib/scorecard/netPercent';
import type { StablefordPointsFn } from '../../../../lib/scoring/modes/stableford';
import {
  buildScorecardGrid,
  stablefordPointsFnFor,
  type ScorecardGrid,
} from '../../../../lib/scorecard/scorecardGrid';
import type { GameMode, ScoringGender } from '../../../../lib/scoring/modes/types';
import { sharesBallOnSomeHole } from '../../../../lib/scoring/modes/types';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { nameLookup } from './leaderboardModel';
import { findInRoster, toRoster, type RosterEntry } from './roster';
import { scorecardHandicapPart, type HandicapPart } from './scorecardHeader';
import { buildScorecardRows, type ScorecardRow, type ScorecardTotals } from './scorecardRows';
import { asModeConfig, matchCourseHandicaps } from './scoringContext';
import { gameHoles } from './segmentRound';
import {
  buildTeamCards,
  cardModeFor,
  findMyTeamCard,
  myTeamCaptainId,
  teamExtraOutcome,
  teamHandicapFor,
  type TeamCard,
} from './teamPlay';
import { teamNameOf } from './teamDisplay';
import { isFullRound } from '../../../../lib/scoring/holeSegment';

export interface PlayerCard {
  /** Kortets eier i rosteret. */
  owner: RosterEntry;
  rows: ScorecardRow[];
  totals: ScorecardTotals;
  grid: ScorecardGrid;
  /** POENG i stableford-familien, NETTO ellers, ingen av dem i en blind runde som pågår. */
  valueRows: ('points' | 'net')[];
  handicapPart: HandicapPart | null;
  /** Laget eieren står på, når laget leverer ett kort. */
  teamCard: TeamCard | null;
  /** Runden har delte hull: radene og motorkallet følger laget (Patsome fra hull 7). */
  sharedHoles: boolean;
  /** Laget leverer samlet. I Patsome leverer hver spiller sitt eget kort. */
  teamMode: boolean;
  /** Blind runde som pågår (#2219): netto, poeng og handicapen holdes tilbake. */
  revealActive: boolean;
  /**
   * #3042 K16-5 (tillegg 2): det glidebryteren for nettoprosent trenger, eller
   * `null` når kortet ikke får bryteren (`netPercentFor`).
   */
  netPercent: CardNetPercent | null;
}

/** Grunnlaget for å lese kortet med en annen nettoprosent. */
export interface CardNetPercent {
  /** Prosenten runden ble spilt med. Der står kortet med de frosne tallene. */
  roundPercent: number;
  rows: NetPercentRow[];
  rawCourseHandicap: number | null;
  fullCourseHandicap: number;
  /** Ligaflightens tak på slag (`hcp_max_strokes`), eller `null`. */
  maxStrokes: number | null;
  pointsFn: StablefordPointsFn | null;
}

/**
 * Formatene der kortet gir slag av forskjellen til den laveste i matchen. De
 * samme tre som `isDifferenceMatch` i `lib/scoring/allocatedStrokes.ts` (ikke
 * eksportert); `playerCard.test.ts` låser at de to er enige.
 */
export const DIFFERENCE_MATCH_MODES: ReadonlySet<string> = new Set([
  'singles_matchplay',
  'fourball_matchplay',
  'round_robin',
]);

/** Kortet til `ownerId`, eller `null` når hen ikke står i spillet. */
export function playerCardFor({
  bundle,
  scores,
  ownerId,
}: {
  bundle: GameBundle;
  /** Slagene, lag-foldet (`useTeamScores`). */
  scores: readonly LocalScore[];
  ownerId: string;
}): PlayerCard | null {
  const roster = toRoster(bundle.players);
  const owner = findInRoster(roster, ownerId);
  if (!owner) return null;

  const mode = bundle.game.gameMode as GameMode;
  const captainId = myTeamCaptainId(roster, ownerId);
  // To spørsmål, og i Patsome ulike svar (#2751). «Har runden delte hull?» styrer
  // radene og motorkallet: hull 18 svarer på det, for patsome er det eneste
  // formatet der svaret varierer per hull, og foursomes-halvdelen der går til
  // 18. Selve rad-eierskapet spørres likevel per hull, inne i
  // `buildScorecardRows`. Et rundekort (#3174) svarer ut fra strekkene sine.
  const cardMode = cardModeFor(bundle.game);
  const sharedHoles = captainId != null && sharesBallOnSomeHole(cardMode);
  // Et rundekort har ingen egne lagslag: matchene har dem. Da finnes ingen netto.
  // Det samme gjelder en minicup, der slagene følger matchen hullet er i (#3199),
  // og Byttelag, der de følger delen (#3209).
  const matchesOwnStrokes =
    typeof cardMode === 'object' || mode === 'mini_cup' || mode === 'mixed_round';
  // «Leverer laget samlet?» styrer alt som sier noe om leveringen, og handicapet
  // i toppen. I Patsome leverer hver spiller sitt eget kort.
  const teamMode = captainId != null && deliveryCoversWholeTeam(mode);
  const teamCard = teamMode
    ? findMyTeamCard(buildTeamCards(roster, nameLookup(bundle.players), undefined, teamNameOf(bundle.game)), ownerId)
    : null;
  // Motoren spørres bare når kortet faktisk har delte hull.
  const leaderboard = sharedHoles && !matchesOwnStrokes ? teamExtraOutcome(bundle, scores) : null;
  const teamNumber = teamCard?.teamNumber ?? owner.player.teamNumber;

  const { rows, totals } = buildScorecardRows({
    holes: gameHoles(bundle),
    scores,
    mode: cardMode,
    game: bundle.game,
    viewerId: ownerId,
    teamOwnerId: captainId,
    teeGender: owner.player.teeGender as ScoringGender,
    courseHandicap: owner.player.courseHandicap ?? 0,
    rawCourseHandicap: owner.player.rawCourseHandicap ?? null,
    matchCourseHandicaps: matchCourseHandicaps(bundle),
    teamNumber,
    leaderboard,
  });

  // #2262: POENG i stableford-familien, NETTO ellers. I en blind runde som
  // pågår, ingen av dem (#2219): samme delte regel som resultatlista
  // (`shouldHideNetto`). Brutto står.
  const revealActive = shouldHideNetto(
    revealState(bundle.game.scoreVisibility as ScoreVisibility, bundle.game.status as GameStatus),
  );
  const pointsFn = revealActive ? null : stablefordPointsFnFor(mode);
  const grid = buildScorecardGrid({ rows, pointsFn });

  return {
    owner,
    rows,
    totals,
    grid,
    valueRows: revealActive || matchesOwnStrokes ? [] : pointsFn ? ['points'] : ['net'],
    handicapPart: scorecardHandicapPart({
      game: bundle.game,
      courseHandicap: owner.player.courseHandicap,
      rawCourseHandicap: owner.player.rawCourseHandicap ?? null,
      teamMode,
      teamHandicap:
        leaderboard != null && teamNumber != null ? teamHandicapFor(leaderboard, teamNumber) : null,
      revealActive,
    }),
    teamCard,
    sharedHoles,
    teamMode,
    revealActive,
    netPercent: netPercentFor({ bundle, owner, rows, pointsFn, teamCard: teamMode || sharedHoles, revealActive }),
  };
}

/**
 * #3042 K16-5 (tillegg 2): bryteren for nettoprosent står bare på et kort som
 * tilhører én spiller, i en hel runde der starten frøs det fulle
 * banehandicapet, og der kortets slag er spillerens eget frosne tall
 * (`playerStrokeHandicap` gir det tilbake). Det er best ball, stableford,
 * slagspill og netto-variantene av shamble, skins, nassau, nines, acey deucey,
 * wolf og bingo bango bongo. En brutto-variant gir 0 slag og får ingen bryter:
 * netto er brutto der. Matchformatene gir slag av forskjellen til den laveste
 * (`DIFFERENCE_MATCH_MODES`), så en annen prosent ville blandet to slags
 * netto. Et lagkort (lagformatene, Patsome fra hull 7) har ingen egen netto.
 */
function netPercentFor(opts: {
  bundle: GameBundle;
  owner: RosterEntry;
  rows: readonly ScorecardRow[];
  pointsFn: StablefordPointsFn | null;
  teamCard: boolean;
  revealActive: boolean;
}): CardNetPercent | null {
  const { bundle, owner } = opts;
  const mode = bundle.game.gameMode as GameMode;
  const full = owner.player.fullCourseHandicap;
  const frozen = owner.player.courseHandicap;
  if (opts.revealActive || opts.teamCard) return null;
  if (!isFullRound(bundle.game.holeRange)) return null;
  if (full == null || frozen == null) return null;
  if (DIFFERENCE_MATCH_MODES.has(mode)) return null;
  const cfg = asModeConfig(mode, bundle.game.modeConfig);
  if (cfg == null) return null;
  const raw = owner.player.rawCourseHandicap ?? null;
  if (playerStrokeHandicap(mode, cfg, frozen, raw) !== frozen) return null;
  return {
    roundPercent: effectiveHcpAllowancePct(mode, bundle.game.hcpAllowancePct ?? 100),
    rows: opts.rows.map((row) => ({
      holeNumber: row.holeNumber,
      par: row.par,
      strokes: row.strokes,
      strokeIndex: row.strokeIndex,
    })),
    rawCourseHandicap: raw,
    fullCourseHandicap: full,
    maxStrokes: effectiveHcpMaxStrokes(mode, bundle.game.hcpMaxStrokes ?? null),
    pointsFn: opts.pointsFn,
  };
}
