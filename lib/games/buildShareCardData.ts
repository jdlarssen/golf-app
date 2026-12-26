/**
 * buildShareCardData — pure data-shaping function for shareable result-card
 * images (#942). Takes a computed ModeResult and resolves it into a
 * ShareCardModel that the image-generation route (built separately) can render
 * without further database access.
 *
 * No I/O. No side effects. Single source of truth for how each mode's score is
 * SHAPED on the card — but NOT how it's worded: the model carries structured
 * values (points/skins counts, vs-par labels, match outcomes), and the route
 * formats them via next-intl so the card follows the viewer's locale (#971).
 * Mirrors the band-routing of computeResultSummaries in lib/scoring/resultSummary.ts.
 */

import type { TeamNames } from '@/lib/games/teamNames';
import { knockoutPlace } from '@/lib/knockout/bracket';
import type { KnockoutBracket } from '@/lib/knockout/setup';
import { miniCupFinal, type MiniCupResult } from '@/lib/scoring/modes/miniCup';
import type { MatchplayMatchResult, ModeResult, ShambleHoleRow, SoloStrokeplayHoleRow } from '@/lib/scoring/modes/types';
import { vsParOverPlayed } from '@/lib/leaderboard/vsPar';

// ---------------------------------------------------------------------------
// Public types
// ---------------------------------------------------------------------------

export type ShareCardBand = 'placement' | 'skins' | 'matchplay';

/**
 * A competitor's score, structured so the route can localize it. `vsPar` is
 * locale-neutral golf notation (U+2212 minus / "E" / "+n") and carries its own
 * display label; `points`/`skins` carry the raw count for `t('points'|'skins')`.
 * #2738: a points game is always `points`, never against par.
 */
export type ShareCardScore =
  | { kind: 'points'; value: number }
  | { kind: 'skins'; value: number }
  | { kind: 'vsPar'; label: string };

export type ShareCardRow = {
  rank: number;
  /** Display name, already resolved by the caller (the result card passes public names, «Marte L.»). */
  name: string;
  /**
   * The names `name` is joined from, one per member in the order the caller's
   * ids had (one for a single player). The result card shortens a long team
   * name to first names from these (#2319).
   */
  memberNames: string[];
  /** #2479: the team's own name, when the organiser gave it one; the card's row shows it. */
  teamName?: string;
  /** Mode-framed score, structured for locale-aware rendering in the route. */
  score: ShareCardScore;
  /** True when this row is the sharer (for podium-row highlight). */
  isSharer: boolean;
  /**
   * The competitor's members, only when the caller asked for them
   * (`withUserIds`). The round report needs them to leave out players without
   * AI consent (#2561); the share card never sees ids.
   */
  userIds?: string[];
  /** The team's number for team rows, only with `withUserIds`. */
  teamNumber?: number;
};

export type ShareCardSide = { label: string; winnerName: string; isSharer: boolean };

/**
 * The sharer's own matchplay outcome. `margin` is locale-neutral ("3&2", "2up"),
 * and `null` when the match was all square and the minicup's tie rule found the
 * winner (#3199): nobody wins «AS».
 */
export type ShareCardMatchOutcome =
  | { kind: 'won'; margin: string | null }
  | { kind: 'lost'; margin: string | null }
  | { kind: 'tied' };

/** The neutral matchplay headline. `undecided` when the match has no result yet; `margin` as above. */
export type ShareCardMatchHeadline =
  | { kind: 'winner'; winnerName: string; margin: string | null }
  | { kind: 'tied' }
  | { kind: 'undecided' };

/** One side of a matchplay card (#2319). */
export type ShareCardMatchSide = {
  /** Members joined with « / », or the side's name (#2479). */
  name: string;
  memberNames: string[];
  /** #2479: the side's own name outside a cup; the card's row shows it. */
  teamName?: string;
  /** False on both sides when the match is halved or has no result yet. */
  won: boolean;
};

export type ShareCardMatch = {
  /** The sharer's outcome, or null when they aren't a participant. */
  sharerOutcome: ShareCardMatchOutcome | null;
  headline: ShareCardMatchHeadline;
  /** Both sides, side 1 first, for the card's two rows (#2319). */
  sides: [ShareCardMatchSide, ShareCardMatchSide];
};

/**
 * A player's place in a minicup (#3199); `null` while the match that gives it is
 * open. In round 1 of a knockout it is only the order in the ball.
 */
export type ShareCardCupPlace = { rank: number | null; name: string; memberNames: string[] };

export type ShareCardModel = {
  band: ShareCardBand;
  /** Top 3 (or fewer) by rank. Empty for the matchplay band. */
  podium: ShareCardRow[];
  /**
   * Every row sharing first place, also past the three on the podium, so a
   * tied first place names all its winners (#2318, #2319). Empty for the
   * matchplay band, an empty field and a skins round where nobody won a skin.
   */
  winners: ShareCardRow[];
  /** Present ONLY when the sharer is a participant AND finished outside the top 3. */
  sharerStrip: ShareCardRow | null;
  /** Matchplay band only; null otherwise. */
  match: ShareCardMatch | null;
  /**
   * #3199: a minicup's four places, by place. The card shows these, and `match`
   * is the final, for the round report. Only set for a minicup.
   */
  cupPlaces?: ShareCardCupPlace[];
  /** #3199: which ball in a knockout for eight or sixteen this is. */
  cupBall?: KnockoutBracket;
  /** Resolved side-tournament winners; pass-through with isSharer computed. */
  sideTournaments: ShareCardSide[];
};

// ---------------------------------------------------------------------------
// Main export
// ---------------------------------------------------------------------------

export function buildShareCardData(opts: {
  result: ModeResult;
  /** userId -> already-resolved display name. */
  nameByUserId: Map<string, string>;
  /** The sharer's userId, or null for a non-participant (=> neutral card, no strip/highlight). */
  sharerId: string | null;
  /**
   * Par for one ball per hole (`par_mens`), for the holes in the game's scope.
   * Drives the vs-par labels on the strokeplay modes, counted only over the
   * holes a competitor has a score on (#2217).
   */
  parByHole: ReadonlyMap<number, number>;
  /** Resolved side-tournament winners. winnerUserId null => unawarded (skip). */
  sideWinners: { label: string; winnerUserId: string | null }[];
  /**
   * Locale-resolved fallback for a competitor whose name is missing from
   * nameByUserId (caller's player list momentarily out of sync) — NEVER the raw
   * userId, which would dump a UUID onto a shared card. The route passes
   * `t('playerFallback')`; defaults to '' for unit tests that always supply names.
   */
  playerFallback?: string;
  /**
   * #2561: put `userIds` (and `teamNumber` on team rows) on the placement
   * rows. Off by default, so the share card's rows are unchanged.
   */
  withUserIds?: boolean;
  /**
   * #2850: the game is a league flight. It has no place, so the card lists
   * every player in the flight instead of cutting the podium at three.
   */
  leagueFlight?: boolean;
  /**
   * #2479: the teams' names (games.team_names). A named team's row is its
   * name; `memberNames` stays the players, so the headline still names them.
   * Without it, or for a team without a name, the row joins the players with
   * « / » as before. Four-ball and foursomes take side 1 and 2's names.
   */
  teamNames?: TeamNames;
}): ShareCardModel {
  const {
    result,
    nameByUserId,
    sharerId,
    parByHole,
    sideWinners,
    playerFallback = '',
    withUserIds = false,
    leagueFlight = false,
    teamNames = {},
  } = opts;
  const vsParScore = makeVsParScore(parByHole);

  const sideTournaments = buildSideTournaments(
    sideWinners,
    nameByUserId,
    sharerId,
    playerFallback,
  );

  switch (result.kind) {
    // -----------------------------------------------------------------------
    // Matchplay family → 'matchplay' band
    // -----------------------------------------------------------------------
    case 'singles_matchplay': {
      const side1Ids = [result.sides[0].userId];
      const side2Ids = [result.sides[1].userId];
      const match = buildMatchplayMatch(result.result, side1Ids, side2Ids, sharerId, nameByUserId, playerFallback, {});
      return { band: 'matchplay', podium: [], winners: [], sharerStrip: null, match, sideTournaments };
    }

    case 'fourball_matchplay': {
      const side1Ids = result.sides[0].players.map((p) => p.userId);
      const side2Ids = result.sides[1].players.map((p) => p.userId);
      const match = buildMatchplayMatch(result.result, side1Ids, side2Ids, sharerId, nameByUserId, playerFallback, teamNames);
      return { band: 'matchplay', podium: [], winners: [], sharerStrip: null, match, sideTournaments };
    }

    case 'foursomes_matchplay': {
      const side1Ids = result.sides[0].players.map((p) => p.userId);
      const side2Ids = result.sides[1].players.map((p) => p.userId);
      const match = buildMatchplayMatch(result.result, side1Ids, side2Ids, sharerId, nameByUserId, playerFallback, teamNames);
      return { band: 'matchplay', podium: [], winners: [], sharerStrip: null, match, sideTournaments };
    }

    // -----------------------------------------------------------------------
    // Skins → 'skins' band
    // -----------------------------------------------------------------------
    case 'skins': {
      const rows: IndividualCompetitor[] = result.players.map((p) => ({
        userIds: [p.userId],
        rank: p.rank,
        score: { kind: 'skins', value: p.totalSkins },
      }));
      return buildPlacementModel('skins', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    // -----------------------------------------------------------------------
    // Stableford → 'placement' band, points
    // -----------------------------------------------------------------------
    case 'stableford': {
      // #2738: the points, also in a game #2625 stamped with
      // `ranking: 'net_to_par'`.
      if (result.variant === 'solo') {
        const rows: IndividualCompetitor[] = result.players.map((p) => ({
          userIds: [p.userId],
          rank: p.rank,
          score: { kind: 'points', value: p.totalPoints },
        }));
        return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
      } else {
        // team stableford
        const rows: IndividualCompetitor[] = result.teams.map((t) => ({
          userIds: t.playerIds,
          teamNumber: t.teamNumber,
          rank: t.rank,
          score: { kind: 'points', value: t.totalPoints },
        }));
        return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
      }
    }

    // -----------------------------------------------------------------------
    // Solo strokeplay → 'placement' band, vs-par label
    // -----------------------------------------------------------------------
    case 'solo_strokeplay': {
      // #2253: a game ranked on net to par shows the engine's own number,
      // against each player's own par. The par_mens map would put a lady on
      // par 72 one stroke off per stroke of par difference.
      const rows: IndividualCompetitor[] = result.players.map((p) => ({
        userIds: [p.userId],
        rank: p.rank,
        score:
          result.ranking === 'net_to_par'
            ? { kind: 'vsPar', label: vsParLabel(p.netToPar) }
            : vsParScore(p.totalNetStrokes, soloUnplayedHoles(result.holes, p.userId), result.holes.length),
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    // -----------------------------------------------------------------------
    // Team strokeplay modes → 'placement' band, vs-par label
    // -----------------------------------------------------------------------
    case 'best_ball': {
      const rows: IndividualCompetitor[] = result.teams.map((t) => ({
        userIds: t.playerIds,
        teamNumber: t.teamNumber,
        rank: t.rank,
        // best_ball uses `total` (net total strokes). #2625: a game ranked on
        // net to par shows the team's own to par, what it is ranked on.
        score:
          result.ranking === 'net_to_par'
            ? { kind: 'vsPar', label: vsParLabel(t.toPar) }
            : vsParScore(t.total, teamUnplayedHoles(t.holes), t.holes.length),
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    case 'texas_scramble': {
      const rows: IndividualCompetitor[] = result.teams.map((t) => ({
        userIds: t.members.map((m) => m.userId),
        teamNumber: t.teamNumber,
        rank: t.rank,
        score:
          result.ranking === 'net_to_par'
            ? { kind: 'vsPar', label: vsParLabel(t.toPar) }
            : vsParScore(t.totalNet, teamUnplayedHoles(t.holes), t.holes.length),
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    case 'shamble': {
      const rows: IndividualCompetitor[] = result.teams.map((t) => ({
        userIds: t.members,
        teamNumber: t.teamNumber,
        rank: t.rank,
        // shamble uses `totalScore` (net strokes sum) — the `count` lowest
        // balls per hole, so par counts `count` times (#2217).
        score:
          result.ranking === 'net_to_par'
            ? { kind: 'vsPar', label: vsParLabel(t.toPar) }
            : vsParScore(
                t.totalScore,
                shambleUnplayedHoles(result.holes, t.teamNumber),
                result.holes.length,
                result.count,
              ),
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    case 'patsome': {
      const rows: IndividualCompetitor[] = result.teams.map((t) => ({
        userIds: t.playerIds,
        teamNumber: t.teamNumber,
        rank: t.rank,
        // patsome uses stableford points
        score: { kind: 'points', value: t.totalPoints },
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    // -----------------------------------------------------------------------
    // Point modes → 'placement' band, points
    // -----------------------------------------------------------------------
    case 'wolf': {
      const rows: IndividualCompetitor[] = result.players.map((p) => ({
        userIds: [p.userId],
        rank: p.rank,
        score: { kind: 'points', value: p.totalPoints },
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    case 'nassau': {
      // Nassau primary ranking is by units won (0-3)
      const rows: IndividualCompetitor[] = result.players.map((p) => ({
        userIds: [p.userId],
        rank: p.rank,
        score: { kind: 'points', value: p.units },
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    case 'bingo_bango_bongo': {
      const rows: IndividualCompetitor[] = result.players.map((p) => ({
        userIds: [p.userId],
        rank: p.rank,
        score: { kind: 'points', value: p.totalPoints },
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    case 'nines': {
      const rows: IndividualCompetitor[] = result.players.map((p) => ({
        userIds: [p.userId],
        rank: p.rank,
        score: { kind: 'points', value: p.totalPoints },
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    case 'round_robin': {
      // Round Robin ranks by totalHoleWins
      const rows: IndividualCompetitor[] = result.players.map((p) => ({
        userIds: [p.userId],
        rank: p.rank,
        score: { kind: 'points', value: p.totalHoleWins },
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    case 'acey_deucey': {
      // Acey Deucey total can be negative — rendered as "{total} poeng"
      const rows: IndividualCompetitor[] = result.players.map((p) => ({
        userIds: [p.userId],
        rank: p.rank,
        score: { kind: 'points', value: p.total },
      }));
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames);
    }

    case 'mixed_round': {
      // Always four players, so the card has room for all. A withdrawn player has
      // no place, so no line (#3209).
      const rows: IndividualCompetitor[] = result.players.flatMap((p) =>
        p.rank === null
          ? []
          : [{ userIds: [p.userId], rank: p.rank, score: { kind: 'points', value: p.points } }],
      );
      return buildPlacementModel('placement', rows, nameByUserId, sharerId, sideTournaments, playerFallback, withUserIds, leagueFlight, teamNames, true);
    }

    // -----------------------------------------------------------------------
    // Minicup (#3199) → the four places, and the final as the singles match it is
    // -----------------------------------------------------------------------
    case 'mini_cup': {
      const final = miniCupFinalWithWinner(result);
      const match = final ? buildShareCardData({ ...opts, result: final }).match : null;
      const { bracket } = result;
      const cupPlaces = result.players.map(({ userId, rank }) => {
        const name = nameByUserId.get(userId) ?? playerFallback;
        const place = bracket?.round === 2 ? knockoutPlace(bracket, rank) : rank;
        return { rank: place, name, memberNames: [name] };
      });
      return {
        band: 'matchplay',
        podium: [],
        winners: [],
        sharerStrip: null,
        match,
        cupPlaces,
        ...(bracket ? { cupBall: bracket } : {}),
        sideTournaments,
      };
    }

    default: {
      // Exhaustive check — TypeScript will error here if a ModeResult kind is unhandled
      const _exhaustive: never = result;
      throw new Error(`Unhandled ModeResult kind: ${JSON.stringify(_exhaustive)}`);
    }
  }
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * A unified competitor representation used internally before resolving names.
 * For individual modes, userIds has one entry. For team modes, all members.
 */
type IndividualCompetitor = {
  /** All userId members for this competitor slot (1 for individual, N for team). */
  userIds: string[];
  /** Set on team competitors only (#2561, for the round report's «Lag N»). */
  teamNumber?: number;
  rank: number;
  score: ShareCardScore;
};

/**
 * Builds the placement/skins band model from a flat list of competitors.
 * Sorts by rank ascending, secondary by resolved display name for stability on ties.
 * Takes the top 3 for the podium, or every row in a league flight (#2850) and in
 * Byttelag (#3209). The card draws the rows it gets, so this is the one cut.
 * Computes sharerStrip when applicable.
 */
function buildPlacementModel(
  band: ShareCardBand,
  competitors: IndividualCompetitor[],
  nameByUserId: Map<string, string>,
  sharerId: string | null,
  sideTournaments: ShareCardSide[],
  playerFallback: string,
  withUserIds: boolean,
  leagueFlight: boolean,
  teamNames: TeamNames,
  mixedRound = false,
): ShareCardModel {
  // Sort: rank ascending, then name ascending for stable tie ordering
  const sorted = [...competitors].sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return resolveTeamName(a.userIds, nameByUserId, playerFallback).localeCompare(
      resolveTeamName(b.userIds, nameByUserId, playerFallback),
    );
  });

  // Resolve all rows
  const allRows: ShareCardRow[] = sorted.map((c) => ({
    rank: c.rank,
    name:
      (c.teamNumber !== undefined ? teamNames[c.teamNumber] : undefined) ??
      resolveTeamName(c.userIds, nameByUserId, playerFallback),
    memberNames: resolveMemberNames(c.userIds, nameByUserId, playerFallback),
    ...(c.teamNumber !== undefined && teamNames[c.teamNumber] !== undefined
      ? { teamName: teamNames[c.teamNumber] }
      : {}),
    score: c.score,
    isSharer: sharerId !== null && c.userIds.includes(sharerId),
    ...(withUserIds
      ? { userIds: c.userIds, ...(c.teamNumber !== undefined ? { teamNumber: c.teamNumber } : {}) }
      : {}),
  }));

  // A league flight has no place (#2850), so nobody is cut at three: the card
  // and the round report list every player in the flight.
  const podium = leagueFlight || mixedRound ? allRows : allRows.slice(0, 3);
  // A skins round where nobody took a skin has no winner, even though the
  // whole field shares rank 1: plain rows, no gold on «0 skins». The same goes for
  // a round of Byttelag where nobody won a point.
  const first = podium[0]?.score;
  const nobodyWon =
    (band === 'skins' && first?.kind === 'skins' && first.value === 0) ||
    (mixedRound && first?.kind === 'points' && first.value === 0);
  // Every row sharing first place, also past the third: four tied on 38 are four
  // winners, even though the podium shows three rows.
  const winners = nobodyWon ? [] : allRows.filter((r) => r.rank === allRows[0].rank);

  // sharerStrip: null if sharerId null, null if sharer in top 3, otherwise their row
  let sharerStrip: ShareCardRow | null = null;
  if (sharerId !== null) {
    const sharerInTop3 = podium.some((r) => r.isSharer);
    if (!sharerInTop3) {
      const sharerRow = allRows.find((r) => r.isSharer) ?? null;
      sharerStrip = sharerRow;
    }
  }

  return { band, podium, winners, sharerStrip, match: null, sideTournaments };
}

/**
 * Resolves a team's display name by joining member names with " / ".
 * Falls back to the caller-supplied `playerFallback` when a name is missing —
 * NEVER the raw userId, which would dump a UUID onto a shared card. (A
 * competitor can be in the computed result but absent from nameByUserId if the
 * caller's player list is momentarily out of sync.)
 */
function resolveTeamName(
  userIds: string[],
  nameByUserId: Map<string, string>,
  playerFallback: string,
): string {
  return resolveMemberNames(userIds, nameByUserId, playerFallback).join(' / ');
}

/** One resolved name per member, with the same fallback as `resolveTeamName`. */
function resolveMemberNames(
  userIds: readonly string[],
  nameByUserId: Map<string, string>,
  playerFallback: string,
): string[] {
  return userIds.map((id) => nameByUserId.get(id) ?? playerFallback);
}

/**
 * A vs-par score builder over the given par map (#2217 D6): total − balls ×
 * (par for the holes the competitor has a score on), via `vsParOverPlayed`.
 * `holesInScope` is the number of hole rows the competitor has; 0 (no rows,
 * as in hand-built fixtures) compares with the full scope par.
 */
function makeVsParScore(parByHole: ReadonlyMap<number, number>) {
  let scopePar = 0;
  for (const par of parByHole.values()) scopePar += par;
  return (
    total: number,
    unplayedHoleNumbers: readonly number[],
    holesInScope: number,
    balls = 1,
  ): ShareCardScore => ({
    kind: 'vsPar',
    label: vsParLabel(
      vsParOverPlayed({
        total,
        scopePar,
        unplayedPars: unplayedHoleNumbers.map((n) => parByHole.get(n) ?? 0),
        holesInScope,
        balls,
      }),
    ),
  });
}

/** Holes a solo player has no net on: the cell is missing or `net` is null. */
function soloUnplayedHoles(holes: readonly SoloStrokeplayHoleRow[], userId: string): number[] {
  return holes
    .filter((h) => h.perPlayer.find((c) => c.userId === userId)?.net == null)
    .map((h) => h.holeNumber);
}

/** Holes a best-ball or scramble team has no net on. */
function teamUnplayedHoles(
  holes: ReadonlyArray<{ holeNumber: number; teamNet: number | null }>,
): number[] {
  return holes.filter((h) => h.teamNet == null).map((h) => h.holeNumber);
}

/** Holes a shamble team has no score on: the cell is missing or `teamScore` is null. */
function shambleUnplayedHoles(holes: readonly ShambleHoleRow[], teamNumber: number): number[] {
  return holes
    .filter((h) => h.teams.find((c) => c.teamNumber === teamNumber)?.teamScore == null)
    .map((h) => h.holeNumber);
}

/**
 * Formats a vs-par difference as a label. Uses U+2212 (minus sign) for
 * negative values, as per the spec: −2 → "−2", 0 → "E", 3 → "+3". `null` (no
 * played hole) → "—".
 */
function vsParLabel(diff: number | null): string {
  if (diff === null) return '—';
  if (diff === 0) return 'E';
  if (diff < 0) return `−${Math.abs(diff)}`; // U+2212 minus sign
  return `+${diff}`;
}

/**
 * How much the winner won by, or `null` when the match ended all square and a
 * tie rule or the organiser found the winner (`miniCupFinalWithWinner`, #3199).
 */
export function winningMargin(
  result: Pick<MatchplayMatchResult, 'winner' | 'marginUp' | 'formatted'>,
): string | null {
  return result.winner !== 'tied' && result.marginUp === 0 ? null : result.formatted;
}

/**
 * The final as `miniCupFinal` has it, and with a winner also when the organiser
 * decided it: no holes up, so `winningMargin` says none.
 */
export function miniCupFinalWithWinner(result: MiniCupResult): ReturnType<typeof miniCupFinal> {
  const match = miniCupFinal(result);
  const line = result.matches.find((m) => m.id === 'final');
  if (!match || line?.decision?.by !== 'organiser') return match;
  return {
    ...match,
    result: {
      winner: match.sides[0].userId === line.winnerUserId ? 'side1' : 'side2',
      marginUp: 0,
      decidedAtHole: match.holes.length,
      remainingAtDecision: 0,
      formatted: '',
    },
  };
}

/**
 * Builds the matchplay match block as structured outcome/headline values, which
 * the route words via next-intl. Returns a non-null match even when the result
 * is null (unresolved match) so the card can show a neutral 'undecided' headline.
 */
function buildMatchplayMatch(
  matchResult: Pick<MatchplayMatchResult, 'winner' | 'marginUp' | 'formatted'> | null,
  side1UserIds: ReadonlyArray<string>,
  side2UserIds: ReadonlyArray<string>,
  sharerId: string | null,
  nameByUserId: Map<string, string>,
  playerFallback: string,
  teamNames: TeamNames,
): ShareCardMatch {
  const sideOf = (ids: ReadonlyArray<string>, won: boolean): ShareCardMatchSide => ({
    name:
      teamNames[ids === side1UserIds ? 1 : 2] ??
      resolveTeamName([...ids], nameByUserId, playerFallback),
    memberNames: resolveMemberNames(ids, nameByUserId, playerFallback),
    ...(teamNames[ids === side1UserIds ? 1 : 2] !== undefined
      ? { teamName: teamNames[ids === side1UserIds ? 1 : 2] }
      : {}),
    won,
  });

  if (matchResult === null) {
    // Match not yet decided
    return {
      sharerOutcome: null,
      headline: { kind: 'undecided' },
      sides: [sideOf(side1UserIds, false), sideOf(side2UserIds, false)],
    };
  }

  const { winner } = matchResult;
  const margin = winningMargin(matchResult);

  // Determine which side the sharer is on (if any)
  const sharerOnSide1 = sharerId !== null && side1UserIds.includes(sharerId);
  const sharerOnSide2 = sharerId !== null && side2UserIds.includes(sharerId);
  const sharerParticipates = sharerOnSide1 || sharerOnSide2;

  // Compute the sharer's outcome (null when they aren't a participant)
  let sharerOutcome: ShareCardMatchOutcome | null = null;
  if (sharerParticipates) {
    if (winner === 'tied') {
      sharerOutcome = { kind: 'tied' };
    } else if (
      (winner === 'side1' && sharerOnSide1) ||
      (winner === 'side2' && sharerOnSide2)
    ) {
      sharerOutcome = { kind: 'won', margin };
    } else {
      sharerOutcome = { kind: 'lost', margin };
    }
  }

  // Compute the neutral headline
  let headline: ShareCardMatchHeadline;
  if (winner === 'tied') {
    headline = { kind: 'tied' };
  } else {
    const winnerIds = winner === 'side1' ? side1UserIds : side2UserIds;
    const winnerName = resolveTeamName([...winnerIds], nameByUserId, playerFallback);
    headline = { kind: 'winner', winnerName, margin };
  }

  return {
    sharerOutcome,
    headline,
    sides: [
      sideOf(side1UserIds, winner === 'side1'),
      sideOf(side2UserIds, winner === 'side2'),
    ],
  };
}

/**
 * Maps sideWinners to ShareCardSide[], skipping entries with null winnerUserId.
 */
function buildSideTournaments(
  sideWinners: { label: string; winnerUserId: string | null }[],
  nameByUserId: Map<string, string>,
  sharerId: string | null,
  playerFallback: string,
): ShareCardSide[] {
  return sideWinners
    .filter((s): s is { label: string; winnerUserId: string } => s.winnerUserId !== null)
    .map((s) => ({
      label: s.label,
      // Never blank on a shared card — same neutral fallback as resolveTeamName.
      winnerName: nameByUserId.get(s.winnerUserId) ?? playerFallback,
      isSharer: s.winnerUserId === sharerId,
    }));
}
