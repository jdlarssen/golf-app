import type { HoleRange } from '@/lib/scoring/holeSegment';
import type { TeamBallStretch } from '@/lib/scoring/modes/types';
import type { CupBatchMatch } from './matchPlan';
import type { RoundMatchType, RoundSetup } from './roundBuild';
import { roundMatchLabel } from './roundMatchText';

/**
 * A built cup round (#3174) as the games to insert: one scorecard per group
 * (`games.is_round_card`), and every match of the group reading its strokes
 * from it through `source_game_id`. Pure; `insertCupMatches` writes it.
 */

type RoundInsertBase = {
  /** Plan-local id. The database gives the game its own. */
  id: string;
  label: string;
  side1: string[];
  side2: string[];
  /** The group, from 1. It sets the start time. */
  flightIndex: number;
};

/** The one scorecard a group keeps. Never a cup match itself. */
export type RoundCardInsert = RoundInsertBase & {
  kind: 'roundCard';
  /** The holes where each team plays one ball. The same for every group. */
  teamBall: readonly TeamBallStretch[];
};

export type RoundMatchInsert = RoundInsertBase & {
  kind: 'roundMatch';
  /** The `id` of the group's scorecard. */
  sourceId: string;
  format: RoundMatchType;
  holes: HoleRange;
  /** `null` = the cup's points. */
  winPoints: number | null;
  tiePoints: number | null;
  allowancePct: number;
};

/** Everything `insertCupMatches` can write. A match from the wizard has no `kind`. */
export type CupInsertMatch =
  | (CupBatchMatch & { kind?: undefined })
  | RoundCardInsert
  | RoundMatchInsert;

/** The scorecard's id in the plan. `roundGameId` makes the row's id from it. */
export const roundCardPlanId = (groupIndex: number) => `card-${groupIndex}`;

/** What a scorecard is called in the database, and the way back to the number. */
export const roundGroupLabel = (group: number) => `Gruppe ${group}`;
export function roundGroupNumber(label: string | null): number | null {
  const number = /^Gruppe ([1-9]\d*)$/.exec(label ?? '')?.[1];
  return number === undefined ? null : Number(number);
}

/**
 * Expects a setup `validateRoundSetup` has accepted. Scorecards first, then the
 * matches group by group in the setup's own order.
 */
export function buildRoundInserts(setup: RoundSetup): (RoundCardInsert | RoundMatchInsert)[] {
  const cardId = roundCardPlanId;
  const cards = setup.groups.map((group, groupIndex): RoundCardInsert => {
    const team = (n: 1 | 2) => group.players.filter((p) => p.team === n).map((p) => p.userId);
    return {
      kind: 'roundCard',
      id: cardId(groupIndex),
      label: roundGroupLabel(groupIndex + 1),
      side1: team(1),
      side2: team(2),
      flightIndex: groupIndex + 1,
      teamBall: setup.teamBall,
    };
  });
  const matches = setup.groups.flatMap((group, groupIndex) =>
    setup.matches.map((match): RoundMatchInsert => {
      const { side1, side2 } = group.sides[match.id];
      return {
        kind: 'roundMatch',
        id: `match-${groupIndex}-${match.id}`,
        sourceId: cardId(groupIndex),
        label: roundMatchLabel(match.type, match.holes),
        side1: [...side1],
        side2: [...side2],
        flightIndex: groupIndex + 1,
        format: match.type,
        holes: match.holes,
        winPoints: match.winPoints,
        tiePoints: match.tiePoints,
        allowancePct: match.allowancePct,
      };
    }),
  );
  return [...cards, ...matches];
}
