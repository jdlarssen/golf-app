import { holeNumbersForRange, holeCountForRange } from '@/lib/games/holeScope';
import type { HoleRange } from '@/lib/scoring/holeSegment';
import type { GameMode } from '@/lib/scoring/modes/types';
import { isValidTiePoints, isValidWinPoints } from './pointsToWin';

/**
 * The rules for a cup round the organiser builds from matches (#3174).
 *
 * The matches, their holes and their points are the same for every group in
 * the round; who plays whom is chosen per group. Each group keeps one
 * scorecard, and all its matches are worked out from those strokes. So two
 * things decide what can be added: the players must share a scorecard, and a
 * hole has one type of ball.
 *
 * Pure: no reads, no writes. The route that saves a setup asks here, and the
 * screen shows the message it gets back.
 */

/** Team ball: one ball per side, one stroke count per side. */
type TeamBallFormat = 'greensome_matchplay' | 'foursomes_matchplay';

/**
 * The match types a round can hold. Best ball has two: `fourball_matchplay`
 * is won hole by hole, `best_ball` on the sum of strokes over the holes.
 */
export const ROUND_MATCH_TYPES = [
  'singles_matchplay',
  'fourball_matchplay',
  'best_ball',
  'greensome_matchplay',
  'foursomes_matchplay',
] as const satisfies readonly GameMode[];

export type RoundMatchType = (typeof ROUND_MATCH_TYPES)[number];

export function isRoundMatchType(value: unknown): value is RoundMatchType {
  return (ROUND_MATCH_TYPES as readonly unknown[]).includes(value);
}

export type RoundMatch = {
  /** The setup's own key for the match, the same in every group. */
  id: string;
  type: RoundMatchType;
  holes: HoleRange;
  /** `null` = the cup's points. */
  winPoints: number | null;
  tiePoints: number | null;
  /** The share of the handicap, 0-100. `ALLOWANCE_DEFAULTS` has the usual one. */
  allowancePct: number;
};

export type RoundGroup = {
  players: readonly { userId: string; team: 1 | 2 }[];
  /** Who plays whom, per `RoundMatch.id`. Side 1 is cup team 1. */
  sides: Readonly<Record<string, { side1: readonly string[]; side2: readonly string[] }>>;
};

export type RoundSetup = {
  /** The holes played as team ball. Every other hole is own ball. */
  teamBall: readonly (HoleRange & { format: TeamBallFormat })[];
  matches: readonly RoundMatch[];
  groups: readonly RoundGroup[];
};

export type RoundSetupErrorCode =
  | 'no_matches'
  | 'holes_invalid'
  | 'team_ball_overlap'
  | 'needs_own_ball'
  | 'needs_team_ball'
  | 'win_points'
  | 'tie_points'
  | 'allowance'
  | 'player_in_two_groups'
  | 'side_size'
  | 'not_same_group'
  | 'not_opposing_teams';

export type RoundSetupError = {
  code: RoundSetupErrorCode;
  /** The match it is about; missing when it is about the round. */
  matchId?: string;
  /** The group it is about; missing when it is the same for every group. */
  groupIndex?: number;
  /** Why, in Norwegian, ready to show. */
  message: string;
};

const TYPE_NAME: Record<RoundMatchType, string> = {
  singles_matchplay: 'singel',
  fourball_matchplay: 'best ball',
  best_ball: 'best ball',
  greensome_matchplay: 'greensome',
  foursomes_matchplay: 'foursomes',
};

const PLAYERS_PER_SIDE: Record<RoundMatchType, 1 | 2> = {
  singles_matchplay: 1,
  fourball_matchplay: 2,
  best_ball: 2,
  greensome_matchplay: 2,
  foursomes_matchplay: 2,
};

function isTeamBallType(type: RoundMatchType): type is TeamBallFormat {
  return type === 'greensome_matchplay' || type === 'foursomes_matchplay';
}

function isValidRange({ from, to }: HoleRange): boolean {
  return Number.isInteger(from) && Number.isInteger(to) && from >= 1 && from <= to && to <= 18;
}

const HOLES_MESSAGE = 'Velg hull fra 1 til 18. Det siste hullet kan ikke komme før det første.';

/** The ball played on each hole; a hole that is not in the map is own ball. */
function teamBallByHole(
  teamBall: RoundSetup['teamBall'],
): { byHole: Map<number, TeamBallFormat>; errors: RoundSetupError[] } {
  const byHole = new Map<number, TeamBallFormat>();
  const errors: RoundSetupError[] = [];
  for (const stretch of teamBall) {
    if (!isValidRange(stretch)) {
      errors.push({ code: 'holes_invalid', message: HOLES_MESSAGE });
      continue;
    }
    const holes = holeNumbersForRange(stretch);
    const taken = holes.find((hole) => byHole.has(hole));
    if (taken !== undefined) {
      errors.push({
        code: 'team_ball_overlap',
        message: `Hull ${taken} ligger i to strekk med lagball. Et hull kan bare være med i ett.`,
      });
    }
    for (const hole of holes) byHole.set(hole, stretch.format);
  }
  return { byHole, errors };
}

/** What is wrong with the match itself, whoever plays it. */
function matchErrors(
  match: RoundMatch,
  teamBall: ReadonlyMap<number, TeamBallFormat>,
): RoundSetupError[] {
  const errors: RoundSetupError[] = [];
  const add = (code: RoundSetupErrorCode, message: string) =>
    errors.push({ code, matchId: match.id, message });

  if (!isValidRange(match.holes)) {
    add('holes_invalid', HOLES_MESSAGE);
  } else if (isTeamBallType(match.type)) {
    const wrong = holeNumbersForRange(match.holes).find((h) => teamBall.get(h) !== match.type);
    if (wrong !== undefined) {
      add(
        'needs_team_ball',
        `Dere spiller ikke ${TYPE_NAME[match.type]} på hull ${wrong}. Velg bare hull der dere gjør det.`,
      );
    }
  } else {
    const wrong = holeNumbersForRange(match.holes).find((h) => teamBall.has(h));
    if (wrong !== undefined) {
      add(
        'needs_own_ball',
        `Dere spiller lagball på hull ${wrong}. Singel og best ball kan bare telle hull der alle spiller egen ball.`,
      );
    }
  }

  if (match.winPoints !== null && !isValidWinPoints(match.winPoints)) {
    add('win_points', 'Poeng for seier må være et tall over 0, med høyst én desimal.');
  }
  if (match.tiePoints !== null && !isValidTiePoints(match.tiePoints)) {
    add('tie_points', 'Poeng ved delt må være 0 eller mer, med høyst én desimal.');
  }
  if (!Number.isInteger(match.allowancePct) || match.allowancePct < 0 || match.allowancePct > 100) {
    add('allowance', 'Andelen av handicapet må være et helt tall fra 0 til 100.');
  }
  return errors;
}

/** What is wrong with who plays whom in one group: the first thing found. */
function sidesError(
  match: RoundMatch,
  group: RoundGroup,
  groupIndex: number,
): RoundSetupError | null {
  const error = (code: RoundSetupErrorCode, message: string): RoundSetupError => ({
    code,
    matchId: match.id,
    groupIndex,
    message,
  });
  const { side1 = [], side2 = [] } = group.sides[match.id] ?? {};
  const perSide = PLAYERS_PER_SIDE[match.type];
  const sizeOf = (side: readonly string[]) => (new Set(side).size === side.length ? side.length : 0);
  if (sizeOf(side1) !== perSide || sizeOf(side2) !== perSide) {
    const name = TYPE_NAME[match.type];
    return error(
      'side_size',
      perSide === 1
        ? `Velg én spiller på hver side. Matchen er ${name}.`
        : `Velg to spillere på hver side. Matchen er ${name}.`,
    );
  }

  const teamOf = new Map(group.players.map((p) => [p.userId, p.team]));
  if ([...side1, ...side2].some((id) => !teamOf.has(id))) {
    return error(
      'not_same_group',
      'Alle i matchen må gå i samme gruppe, for de deler scorekort.',
    );
  }
  if (side1.some((id) => teamOf.get(id) !== 1) || side2.some((id) => teamOf.get(id) !== 2)) {
    return error(
      'not_opposing_teams',
      'En match går mellom de to cuplagene. Velg spillere fra hvert sitt lag.',
    );
  }
  return null;
}

/** Everything that stops the setup from being saved. Empty = it can be. */
export function validateRoundSetup(setup: RoundSetup): RoundSetupError[] {
  if (setup.matches.length === 0) {
    return [{ code: 'no_matches', message: 'Runden har ingen matcher. Legg til minst én.' }];
  }

  const { byHole, errors } = teamBallByHole(setup.teamBall);
  for (const match of setup.matches) errors.push(...matchErrors(match, byHole));

  const seen = new Set<string>();
  setup.groups.forEach((group, groupIndex) => {
    if (group.players.some((p) => seen.has(p.userId))) {
      errors.push({
        code: 'player_in_two_groups',
        groupIndex,
        message: 'En spiller kan bare gå i én gruppe.',
      });
    }
    for (const p of group.players) seen.add(p.userId);

    for (const match of setup.matches) {
      const error = sidesError(match, group, groupIndex);
      if (error) errors.push(error);
    }
  });
  return errors;
}

/**
 * The points a new match starts with: one for every nine holes, at least one,
 * and half of that to each side when it is tied. Whole points for the win keep
 * the tie at one decimal.
 */
export function suggestMatchPoints(holes: HoleRange): { winPoints: number; tiePoints: number } {
  const winPoints = Math.max(1, Math.round(holeCountForRange(holes) / 9));
  return { winPoints, tiePoints: winPoints / 2 };
}
