/**
 * buildRoundReportFacts — pure fact-serializer for the AI round-report
 * generator (#1008). Takes a computed `ModeResult` and shapes a compact,
 * JSON-serializable facts object that becomes the ONLY source of numbers
 * the LLM is allowed to use.
 *
 * No I/O. No side effects. Reuses `buildShareCardData` for standings/winner/
 * matchplay-headline — this module never re-derives a total, a rank, or a
 * margin from raw `ModeResult` fields. That's the acceptance criterion in
 * the contract (#1008): "the report never states numbers contradicting the
 * leaderboard", enforced by construction (single computation path) plus the
 * Type A tests here (facts numbers === ModeResult numbers).
 *
 * Bands mirror `ShareCardBand` plus the skins/matchplay split already used
 * by `buildShareCardData`/`computeResultSummaries`:
 *  - 'matchplay' — singles/fourball/foursomes (incl. greensome/chapman/
 *    gruesome, which alias to the foursomes `ModeResult.kind` at the scoring
 *    layer).
 *  - 'skins'     — skins.
 *  - 'placement' — everything else (individual + team strokeplay/stableford/
 *    scramble + point games).
 */

import type { GameMode, ModeResult } from '@/lib/scoring/modes/types';
import { MODE_LABELS } from '@/lib/scoring/modes/types';
import { runningMatchStatus } from '@/lib/scoring/modes/matchplayRunningStatus';
import { knockoutMatchName, knockoutPlace, matchAfterRound1 } from '@/lib/knockout/bracket';
import { matchNameNo } from '@/lib/knockout/matchNameNo';
import type { KnockoutBracket } from '@/lib/knockout/setup';
import { formatSignedPoints } from '@/lib/leaderboard/vsPar';
import { formatPublicName } from '@/lib/names/formatPublicName';
import { formatRevealName } from '@/lib/names/formatRevealName';
import type { FlightLeagueFacts } from '@/lib/league/flightLeagueFacts';
import { buildShareCardData, miniCupFinalWithWinner, winningMargin, type ShareCardBand, type ShareCardRow, type ShareCardScore } from './buildShareCardData';
import { isUnplacedLeagueCard } from './finishedResultBadge';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type RoundReportBand = ShareCardBand;

export type RoundReportStandingRow = {
  /** Left out for a league flight (#2712, #2850): no place. */
  rank?: number;
  name: string;
  /** Mode-framed score label, already formatted (vs-par / points / skins). */
  scoreLabel: string;
};

export type RoundReportCheckpoint = {
  afterHole: number;
  /**
   * Running raw-score leader at this marker. At the FINAL scored hole the
   * leader is the standings winner (tiebreak included), never the raw-sum
   * leader — otherwise a raw tie makes the facts contradict `winnerName`
   * (#1029). Ties at mid-round markers keep first-encountered raw leader.
   */
  leaderName: string;
};

export type RoundReportMatchplayFacts =
  | { undecided: true }
  | {
      undecided: false;
      winnerName: string;
      /**
       * Golf-notation margin, e.g. '3&2', '2up', 'AS' — verbatim from ModeResult.
       * `null` when a tie rule or the organiser found the winner (`winningMargin`, #3199).
       */
      margin: string | null;
      /** Only present when the match was decided before hole 18 (mat-em). */
      decidedAtHole: number | null;
      /** Number of times the lead changed sides across the played holes. */
      leadChanges: number;
      /** Biggest lead side 1 held at any point (holes up), 0 if never ahead. */
      biggestLeadSide1: number;
      /** Biggest lead side 2 held at any point (holes up), 0 if never ahead. */
      biggestLeadSide2: number;
    };

export type RoundReportSkinsFacts = {
  bigSkinHoles: Array<{
    holeNumber: number;
    skinsAwarded: number;
    winnerName: string;
    carriedIn: number;
  }>;
  /** Unwon pot hanging at the last resolved hole. 0 = nothing carried. */
  carriedPot: number;
};

export type RoundReportFacts = {
  /** #2561: null when the name mentions a player without «ja» (`lib/ai/gameNameGuard.ts`). */
  gameName: string | null;
  courseName: string | null;
  formatLabel: string;
  band: RoundReportBand;
  /**
   * #2983: the game is a league flight. The names are then «Jørgen L.»
   * (`reportName`), and nobody wins (#2712).
   */
  leagueFlight?: true;
  /**
   * #2983: one player played the flight; nobody else was in it. Without it
   * the model filled the gap with the others «hiding their cards» (22.11).
   */
  soloFlight?: true;
  /** #2983: how the flight stands in the league right now (`buildFlightLeagueFacts`). */
  league?: FlightLeagueFacts;
  winnerName: string | null;
  standings: RoundReportStandingRow[];
  /** Number of holes with at least one recorded score, computed deterministically. */
  scoredHoles: number;
  /** Only present for solo strokeplay/stableford — leader after holes 6/12/18. */
  checkpoints?: RoundReportCheckpoint[];
  /**
   * Present (true) when the top two placement rows carry the same score label
   * — the raw scores tied and the winner was separated only by the tiebreak
   * cascade. Lets the report say «avgjort på tiebreak» with cover (#1029).
   */
  decidedByTiebreak?: true;
  /** Only present when band === 'placement' AND a margin was cheaply derivable. */
  margin?: string;
  /** Only present when band === 'matchplay'. */
  matchplay?: RoundReportMatchplayFacts;
  /** Only present when band === 'skins'. */
  skins?: RoundReportSkinsFacts;
  /**
   * #3199: a ball in a knockout over two rounds. Which match the matchplay
   * block is about, and what its winner got, or `null` when it has none. A
   * knockout for four has no such block: its final is the final.
   */
  knockoutMatch?: { name: string; winner: string | null };
};

export type BuildRoundReportFactsOpts = {
  result: ModeResult;
  /** userId -> already-resolved display name (formatRevealName applied by caller). */
  nameByUserId: Map<string, string>;
  /** #2561: null when the name mentions a player without «ja» (`lib/ai/gameNameGuard.ts`). */
  gameName: string | null;
  courseName: string | null;
  gameMode: GameMode;
  /**
   * Par per hole (`par_mens`) over the game's scope, passed to the share card
   * so the standings' vs-par labels count only the played holes (#2217).
   * Empty when the course holes are unknown.
   */
  parByHole: ReadonlyMap<number, number>;
  /**
   * #1441: holes in scope for this game — drives the matchplay band's
   * "went the distance" check (`decidedAtHole === totalHoles` reads as no
   * mat-em finish). Optional, defaulting to 18 for callers that omit it
   * (byte-identical to pre-#1441 behavior — every existing caller/fixture
   * is a full 18-hole game). Deliberately NOT derived from
   * `result.holes.length`: real ModeResult output always has one row per
   * hole-in-scope, but hand-built test fixtures don't always populate the
   * full array, so relying on it would make facts silently wrong.
   */
  totalHoles?: number;
  /**
   * #2561 PR B: the players who said yes to AI texts (`readAiAllowedUserIds`).
   * Everyone else is left out wherever a name or a result would reach the
   * facts: their standings row is dropped (the others keep their real rank),
   * a team is named after its members who said yes («Lag N» when none did),
   * winnerName is null when the winner did not, a checkpoint they lead is
   * dropped, and the matchplay or skins block goes when any party did not.
   * Omitted = everyone (pure callers and the existing fixtures).
   */
  aiAllowedUserIds?: ReadonlySet<string>;
  /**
   * #2712 (owner 31.10): the game is a league flight. It has no
   * placement and no win, so the facts crown nobody (the prompt's «Er
   * winnerName null, kårer du ingen vinner») and the row carries no rank.
   */
  leagueFlight?: boolean;
  /** #2983: the players who did not withdraw. One gives `soloFlight`. */
  activePlayerCount?: number;
  /** #2983: the league block of a league flight, when it could be read. */
  league?: FlightLeagueFacts | null;
};

/** The winner of the last final. In any other ball the report may not say this (`checkRoundReport`). */
export const WON_KNOCKOUT = 'vant hele sluttspillet';

// nb-only surface by design (#1527) — rundereferatet skrives på norsk.
const PLAYER_FALLBACK = 'Ukjent spiller';

/**
 * The name a player has in the report. A league flight uses the public form
 * («Jørgen L.»), the same as the league's news story and its mail (the owner
 * 23.11); every other game keeps the name with the nickname.
 */
export function reportName(user: { name: string | null; nickname: string | null }, leagueFlight: boolean): string {
  if (leagueFlight) return formatPublicName(user) ?? PLAYER_FALLBACK;
  return formatRevealName(user.name ?? PLAYER_FALLBACK, user.nickname);
}

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export function buildRoundReportFacts(
  opts: BuildRoundReportFactsOpts,
): RoundReportFacts {
  const { result, nameByUserId, gameName, courseName, gameMode, parByHole } = opts;
  const totalHoles = opts.totalHoles ?? 18;
  const allowed = opts.aiAllowedUserIds;
  const isAllowed = (userId: string) => allowed === undefined || allowed.has(userId);

  // #3199: the card shows the final of a minicup, so the match facts are its too.
  const final = opts.result.kind === 'mini_cup' ? miniCupFinalWithWinner(opts.result) : null;
  const byOrganiser =
    opts.result.kind === 'mini_cup' &&
    opts.result.matches.some((m) => m.id === 'final' && m.decision?.by === 'organiser');
  const matchResult = final ?? result;

  const card = buildShareCardData({
    result,
    nameByUserId,
    sharerId: null,
    parByHole,
    sideWinners: [],
    playerFallback: PLAYER_FALLBACK,
    withUserIds: true,
    leagueFlight: opts.leagueFlight ?? false,
  });

  /** The row's name as the facts may show it, or null when the row must go. */
  const visibleName = (row: ShareCardRow): string | null => {
    const ids = row.userIds;
    // A row without ids cannot be checked, so with a filter it never shows.
    if (ids === undefined) return allowed === undefined ? row.name : null;
    const allowedIds = ids.filter(isAllowed);
    if (allowedIds.length === ids.length) return row.name;
    if (row.teamNumber === undefined) return null;
    if (allowedIds.length === 0) return `Lag ${row.teamNumber}`;
    return joinNames(allowedIds, nameByUserId);
  };

  const unplaced = isUnplacedLeagueCard(card, opts.leagueFlight ?? false);

  const standings: RoundReportStandingRow[] = card.podium.flatMap((row) => {
    const name = visibleName(row);
    if (name === null) return [];
    const scoreLabel = formatScoreLabel(row.score);
    return [unplaced ? { name, scoreLabel } : { rank: row.rank, name, scoreLabel }];
  });

  const winnerRow = card.winners[0];
  const matchplayVisible = card.band !== 'matchplay' || matchplayPartiesAllowed(matchResult, isAllowed);
  const winnerName = unplaced
    ? null
    : winnerRow
      ? // #3209: everyone who shares the win in Byttelag, or none when one said no.
        result.kind === 'mixed_round'
        ? allNames(card.winners.map(visibleName))
        : visibleName(winnerRow)
      : matchplayVisible
        ? matchplayWinnerNameFallback(card)
        : null;

  const facts: RoundReportFacts = {
    gameName,
    courseName,
    formatLabel: MODE_LABELS[gameMode],
    band: card.band,
    winnerName,
    standings,
    scoredHoles: computeScoredHoles(result),
    ...flightFacts(opts),
  };

  if (card.band === 'matchplay') {
    if (matchplayVisible) {
      facts.matchplay = buildMatchplayFacts(
        matchResult,
        nameByUserId,
        final ? final.holes.length : totalHoles,
      );
      const { cupBall } = card;
      if (cupBall) {
        facts.knockoutMatch = {
          name: matchNameNo(knockoutMatchName(cupBall, 'final')),
          winner: facts.matchplay.undecided ? null : wonInBall(cupBall),
        };
      }
      // Level after the last hole, so the organiser's rule found the winner.
      if (final?.result && final.result.marginUp === 0 && !byOrganiser) facts.decidedByTiebreak = true;
    }
  } else if (card.band === 'skins' && result.kind === 'skins') {
    const skins = buildSkinsFacts(result, nameByUserId);
    if (skins.winnerUserIds.every(isAllowed)) facts.skins = skins.facts;
  } else if (card.band === 'placement' && !unplaced) {
    // #2712: in a league flight nobody leads, so no checkpoints either.
    const finalLeader: FinalLeader =
      winnerRow === undefined
        ? { kind: 'none' }
        : winnerName === null
          ? { kind: 'hidden' }
          : { kind: 'name', name: winnerName };
    const checkpoints = buildCheckpoints(result, nameByUserId, finalLeader, isAllowed);
    if (checkpoints) facts.checkpoints = checkpoints;
    // The tiebreak flag says the winner was level with the runner-up, so it
    // is read off the full podium and kept only when both may be shown: a tie
    // is the runner-up's result too.
    const [first, second] = card.podium;
    if (
      winnerName !== null &&
      first !== undefined &&
      second !== undefined &&
      visibleName(second) !== null &&
      first.rank !== second.rank &&
      formatScoreLabel(first.score) === formatScoreLabel(second.score)
    ) {
      facts.decidedByTiebreak = true;
    }
  }

  return facts;
}

/** What number 1 in a ball got (#3199), as «Alice …». */
function wonInBall(ball: KnockoutBracket): string {
  if (ball.round === 1) return `er videre til ${matchNameNo({ name: matchAfterRound1(ball.size) })} i runde 2`;
  const place = knockoutPlace(ball, 1);
  return place === 1 ? WON_KNOCKOUT : `fikk ${place}. plass i sluttspillet`;
}

/** #2983: what the facts say about the flight: a league flight, a flight of one, the league block. */
function flightFacts(
  opts: BuildRoundReportFactsOpts,
): Pick<RoundReportFacts, 'leagueFlight' | 'soloFlight' | 'league'> {
  return {
    ...(opts.leagueFlight ? { leagueFlight: true as const } : {}),
    ...(opts.activePlayerCount === 1 ? { soloFlight: true as const } : {}),
    ...(opts.leagueFlight && opts.league ? { league: opts.league } : {}),
  };
}

/**
 * #2561: whether the facts name anyone who said yes. When the only players who
 * said yes are off the podium, every row, the winner and every checkpoint are
 * gone (or a row reads «Lag N»), and a report would be about nobody.
 *
 * `shownNames` are the display names of the players who said yes. A team row
 * counts when one of its « / »-joined names is among them. A matchplay block
 * is only kept when both parties said yes, so it counts as it is; a skins
 * block counts only through a named big-skin winner.
 */
export function factsShowAnyPlayer(
  facts: RoundReportFacts,
  shownNames: ReadonlySet<string>,
): boolean {
  const named = (name: string | null | undefined) =>
    name != null && name.split(' / ').some((part) => shownNames.has(part));
  return (
    facts.standings.some((row) => named(row.name)) ||
    named(facts.winnerName) ||
    facts.matchplay !== undefined ||
    (facts.skins?.bigSkinHoles ?? []).some((hole) => named(hole.winnerName)) ||
    (facts.checkpoints ?? []).some((c) => named(c.leaderName))
  );
}

// ---------------------------------------------------------------------------
// Score-label formatting (from the already-structured ShareCardScore)
// ---------------------------------------------------------------------------

/** The names joined with « / », or null when one of them is hidden. */
function allNames(names: readonly (string | null)[]): string | null {
  return names.includes(null) ? null : names.join(' / ');
}

function formatScoreLabel(score: ShareCardScore): string {
  switch (score.kind) {
    case 'points':
      return `${formatSignedPoints(score.value).replace('.', ',')} poeng`;
    case 'skins':
      return `${score.value} skins`;
    case 'vsPar':
      return score.label;
  }
}

/** buildShareCardData returns `winners: []` for the matchplay band (no podium). */
function matchplayWinnerNameFallback(card: ReturnType<typeof buildShareCardData>): string | null {
  if (card.band !== 'matchplay' || card.match === null) return null;
  return card.match.headline.kind === 'winner' ? card.match.headline.winnerName : null;
}

// ---------------------------------------------------------------------------
// scoredHoles — deterministic per-kind hole counting.
//
// "At least one recorded score" means: at least one participant's `gross`
// (or side gross, for matchplay) is non-null on that hole row. Every
// ModeResult variant carries per-hole rows somewhere — top-level `holes`,
// or nested under `teams[].holes` for the team-owned-scorecard formats.
// ---------------------------------------------------------------------------

function computeScoredHoles(result: ModeResult): number {
  switch (result.kind) {
    case 'solo_strokeplay':
    case 'skins':
    case 'nines':
    case 'acey_deucey':
    case 'nassau':
      return result.holes.filter((h) => h.perPlayer.some((p) => p.gross !== null)).length;

    case 'wolf':
      // WolfHoleRow has no per-hole gross field (choice/outcome-driven, not a
      // raw-score row) — fall back to `outcome !== 'pending'` as the closest
      // available "this hole was resolved" signal.
      return result.holes.filter((h) => h.outcome !== 'pending').length;

    case 'bingo_bango_bongo':
      // BingoBangoBongoHoleRow tracks achievement-winners, not gross — a hole
      // counts as scored once at least one of bingo/bango/bongo was awarded.
      return result.holes.filter(
        (h) => h.bingoUserId !== null || h.bangoUserId !== null || h.bongoUserId !== null,
      ).length;

    case 'stableford':
      if (result.variant === 'solo') {
        return result.holes.filter((h) => h.perPlayer.some((p) => p.gross !== null)).length;
      }
      // Team stableford: per-hull rows live under teams[].holes (captain-owned
      // rows are shared across 4BBB partners, so scan every team).
      return countScoredHolesAcrossTeams(result.teams, (h) => h.players.some((p) => p.gross !== null));

    case 'best_ball':
      return countScoredHolesAcrossTeams(result.teams, (h) => h.players.some((p) => p.gross !== null));

    case 'texas_scramble':
      return countScoredHolesAcrossTeams(result.teams, (h) => h.teamGross !== null);

    case 'patsome':
      return countScoredHolesAcrossTeams(
        result.teams,
        (h) => h.players.some((p) => p.gross !== null) || h.teamGross !== null,
      );

    case 'shamble':
      return result.holes.filter((h) =>
        h.teams.some((t) => t.perPlayer.some((p) => p.gross !== null)),
      ).length;

    case 'singles_matchplay':
      return result.holes.filter((h) => h.side1Gross !== null || h.side2Gross !== null).length;

    case 'fourball_matchplay':
      return result.holes.filter(
        (h) =>
          h.side1Players.some((p) => p.gross !== null) ||
          h.side2Players.some((p) => p.gross !== null),
      ).length;

    case 'foursomes_matchplay':
      return result.holes.filter((h) => h.side1Gross !== null || h.side2Gross !== null).length;

    case 'round_robin':
      return result.holes.filter(
        (h) =>
          h.side1Players.some((p) => p.gross !== null) ||
          h.side2Players.some((p) => p.gross !== null),
      ).length;

    // The hole lines have no gross score, so the engine's own count (#3209).
    case 'mixed_round':
      return result.holesCounted;

    case 'mini_cup':
      return new Set(
        result.matches.flatMap(({ match }) =>
          (match?.holes ?? [])
            .filter((h) => h.side1Gross !== null || h.side2Gross !== null)
            .map((h) => h.holeNumber),
        ),
      ).size;

    default: {
      const _exhaustive: never = result;
      throw new Error(`Unhandled ModeResult kind: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

/**
 * Union of hole-numbers considered "scored" across a team-owned-scorecard
 * format's `teams[].holes` rows — a hole counts once any team has a
 * recorded score on it, even if other teams haven't reached that hole yet.
 */
function countScoredHolesAcrossTeams<T extends { holeNumber: number }>(
  teams: ReadonlyArray<{ holes: ReadonlyArray<T> }>,
  isScored: (hole: T) => boolean,
): number {
  const scoredHoleNumbers = new Set<number>();
  for (const team of teams) {
    for (const hole of team.holes) {
      if (isScored(hole)) scoredHoleNumbers.add(hole.holeNumber);
    }
  }
  return scoredHoleNumbers.size;
}

// ---------------------------------------------------------------------------
// Matchplay extra facts — margin, decidedAtHole, momentum
// ---------------------------------------------------------------------------

function buildMatchplayFacts(
  result: ModeResult,
  nameByUserId: Map<string, string>,
  totalHoles: number,
): RoundReportMatchplayFacts {
  if (
    result.kind !== 'singles_matchplay' &&
    result.kind !== 'fourball_matchplay' &&
    result.kind !== 'foursomes_matchplay'
  ) {
    // Should be unreachable — buildShareCardData only returns band='matchplay'
    // for these three kinds — but keep the guard explicit and honest.
    return { undecided: true };
  }

  if (result.result === null) return { undecided: true };

  const side1UserIds = matchplaySideUserIds(result, 1);
  const side2UserIds = matchplaySideUserIds(result, 2);
  const winnerUserIds = result.result.winner === 'side1' ? side1UserIds : side2UserIds;
  const winnerName = joinNames(winnerUserIds, nameByUserId);

  const holeResults = result.holes.map((h) => h.result);
  const running = runningMatchStatus(holeResults).filter((v): v is number => v !== null);
  const { leadChanges, biggestLeadSide1, biggestLeadSide2 } = computeMomentum(running);

  // #1441: compare against holes-in-scope (passed in by the caller, default
  // 18), not a hardcoded 18. Without this, a front9/back9 match that goes
  // the distance (decidedAtHole === totalHoles === 9) would read `9 < 18`
  // as true and wrongly report a mat-em finish instead of "gikk hele veien".
  // The engine counts holes played; the report names the hole. They differ in a
  // match on holes 10–18 (#3174).
  const firstHole = result.holes[0]?.holeNumber ?? 1;
  return {
    undecided: false,
    winnerName,
    margin: winningMargin(result.result),
    decidedAtHole:
      result.result.decidedAtHole < totalHoles ? firstHole + result.result.decidedAtHole - 1 : null,
    leadChanges,
    biggestLeadSide1,
    biggestLeadSide2,
  };
}

function matchplaySideUserIds(
  result:
    | Extract<ModeResult, { kind: 'singles_matchplay' }>
    | Extract<ModeResult, { kind: 'fourball_matchplay' }>
    | Extract<ModeResult, { kind: 'foursomes_matchplay' }>,
  sideNumber: 1 | 2,
): string[] {
  // Narrow on `result.kind` before touching `sides` — TS can't distribute the
  // union across `result.sides[i]` on its own (indexed access isn't
  // discriminated the way `result.kind` is).
  if (result.kind === 'singles_matchplay') {
    return [result.sides[sideNumber - 1].userId];
  }
  return result.sides[sideNumber - 1].players.map((p) => p.userId);
}

/** #2561: every player in the match said yes (always true outside matchplay). */
function matchplayPartiesAllowed(
  result: ModeResult,
  isAllowed: (userId: string) => boolean,
): boolean {
  if (
    result.kind !== 'singles_matchplay' &&
    result.kind !== 'fourball_matchplay' &&
    result.kind !== 'foursomes_matchplay'
  ) {
    return true;
  }
  return [...matchplaySideUserIds(result, 1), ...matchplaySideUserIds(result, 2)].every(isAllowed);
}

/**
 * Momentum from the `runningMatchStatus` sequence: lead changes = number of
 * sign flips (positive <-> negative, ignoring zero/AS plateaus), plus the
 * biggest lead (max holesUp) each side ever held.
 */
function computeMomentum(running: number[]): {
  leadChanges: number;
  biggestLeadSide1: number;
  biggestLeadSide2: number;
} {
  let leadChanges = 0;
  let lastSign = 0;
  let biggestLeadSide1 = 0;
  let biggestLeadSide2 = 0;

  for (const holesUp of running) {
    if (holesUp > biggestLeadSide1) biggestLeadSide1 = holesUp;
    if (-holesUp > biggestLeadSide2) biggestLeadSide2 = -holesUp;

    const sign = Math.sign(holesUp);
    if (sign !== 0 && lastSign !== 0 && sign !== lastSign) leadChanges += 1;
    if (sign !== 0) lastSign = sign;
  }

  return { leadChanges, biggestLeadSide1, biggestLeadSide2 };
}

// ---------------------------------------------------------------------------
// Skins extra facts
// ---------------------------------------------------------------------------

function buildSkinsFacts(
  result: Extract<ModeResult, { kind: 'skins' }>,
  nameByUserId: Map<string, string>,
): { facts: RoundReportSkinsFacts; winnerUserIds: string[] } {
  const bigSkins = result.holes.filter((h) => h.skinsAwarded >= 2 && h.winnerUserId !== null);
  const bigSkinHoles = bigSkins.map((h) => ({
    holeNumber: h.holeNumber,
    skinsAwarded: h.skinsAwarded,
    winnerName: nameByUserId.get(h.winnerUserId as string) ?? PLAYER_FALLBACK,
    carriedIn: h.carriedIn,
  }));

  return {
    facts: { bigSkinHoles, carriedPot: result.carriedPot },
    winnerUserIds: bigSkins.map((h) => h.winnerUserId as string),
  };
}

// ---------------------------------------------------------------------------
// Placement checkpoints — solo_strokeplay / solo stableford only (cheap
// cumulative-leader lookup at fixed hole markers).
// ---------------------------------------------------------------------------

/**
 * Who the last checkpoint names: the standings winner (`name`), nobody because
 * the winner did not say yes to AI texts (`hidden`, #2561: the checkpoint is
 * dropped), or the raw leader because there is no winner row (`none`).
 */
type FinalLeader = { kind: 'name'; name: string } | { kind: 'hidden' } | { kind: 'none' };

function buildCheckpoints(
  result: ModeResult,
  nameByUserId: Map<string, string>,
  finalLeader: FinalLeader,
  isAllowed: (userId: string) => boolean,
): RoundReportCheckpoint[] | null {
  if (result.kind === 'solo_strokeplay') {
    return checkpointsFromCumulative(
      result.holes.map((h) => ({
        holeNumber: h.holeNumber,
        perPlayer: h.perPlayer.map((p) => ({ userId: p.userId, value: p.net })),
      })),
      nameByUserId,
      // Lower cumulative net strokes = leading.
      (a, b) => a - b,
      finalLeader,
      isAllowed,
    );
  }

  if (result.kind === 'stableford' && result.variant === 'solo') {
    return checkpointsFromCumulative(
      result.holes.map((h) => ({
        holeNumber: h.holeNumber,
        perPlayer: h.perPlayer.map((p) => ({ userId: p.userId, value: p.gross !== null ? p.points : null })),
      })),
      nameByUserId,
      // Higher cumulative points = leading.
      (a, b) => b - a,
      finalLeader,
      isAllowed,
    );
  }

  return null;
}

/**
 * Shared checkpoint-derivation for solo strokeplay/stableford: walks holes in
 * order accumulating each player's per-hole value, and records the leader
 * (by `compare`) after hole 6, hole 12, and the final scored hole. A hole
 * with a null value for a player doesn't change that player's running total
 * (mirrors "hole not played yet" — pick-up holes stay excluded).
 *
 * The LAST checkpoint always sits at the final scored hole, i.e. it describes
 * the finished round — so its leader is `finalLeaderName` (the standings
 * winner, tiebreak included), never the raw-sum leader. A raw tie otherwise
 * produces facts where «ledet etter siste hull» contradicts `winnerName`
 * (#1029).
 *
 * #2561: a checkpoint led by a player without AI consent is dropped, and so is
 * the last one when the winner is hidden (`finalLeader.kind === 'hidden'`).
 */
function checkpointsFromCumulative(
  holes: Array<{ holeNumber: number; perPlayer: Array<{ userId: string; value: number | null }> }>,
  nameByUserId: Map<string, string>,
  compare: (a: number, b: number) => number,
  finalLeader: FinalLeader,
  isAllowed: (userId: string) => boolean,
): RoundReportCheckpoint[] | null {
  const sorted = [...holes].sort((a, b) => a.holeNumber - b.holeNumber);
  const cumulative = new Map<string, number>();
  const leaders: Array<{ afterHole: number; userId: string }> = [];

  const markers = new Set([6, 12]);
  let lastScoredHole: number | null = null;

  for (const hole of sorted) {
    let anyScored = false;
    for (const p of hole.perPlayer) {
      if (p.value === null) continue;
      anyScored = true;
      cumulative.set(p.userId, (cumulative.get(p.userId) ?? 0) + p.value);
    }
    if (anyScored) lastScoredHole = hole.holeNumber;
    if (markers.has(hole.holeNumber) && cumulative.size > 0) {
      const leader = leaderFromCumulative(cumulative, compare);
      if (leader) leaders.push({ afterHole: hole.holeNumber, userId: leader });
    }
  }

  if (lastScoredHole !== null && !markers.has(lastScoredHole) && cumulative.size > 0) {
    const leader = leaderFromCumulative(cumulative, compare);
    if (leader) leaders.push({ afterHole: lastScoredHole, userId: leader });
  }

  const checkpoints: RoundReportCheckpoint[] = [];
  leaders.forEach((leader, i) => {
    const isFinal = i === leaders.length - 1;
    if (isFinal && finalLeader.kind === 'name') {
      checkpoints.push({ afterHole: leader.afterHole, leaderName: finalLeader.name });
      return;
    }
    if (isFinal && finalLeader.kind === 'hidden') return;
    if (!isAllowed(leader.userId)) return;
    checkpoints.push({
      afterHole: leader.afterHole,
      leaderName: nameByUserId.get(leader.userId) ?? PLAYER_FALLBACK,
    });
  });

  return checkpoints.length > 0 ? checkpoints : null;
}

function leaderFromCumulative(
  cumulative: Map<string, number>,
  compare: (a: number, b: number) => number,
): string | null {
  let bestUserId: string | null = null;
  let bestValue = 0;
  for (const [userId, value] of cumulative) {
    if (bestUserId === null || compare(value, bestValue) < 0) {
      bestUserId = userId;
      bestValue = value;
    }
  }
  return bestUserId;
}

// ---------------------------------------------------------------------------
// Name helpers
// ---------------------------------------------------------------------------

function joinNames(userIds: string[], nameByUserId: Map<string, string>): string {
  return userIds.map((id) => nameByUserId.get(id) ?? PLAYER_FALLBACK).join(' / ');
}
