/**
 * Step 4's second screen in the new-game wizard (#2321, #2456, #2478): which
 * parts it shows, and the team sizes «Trekk tilfeldig» and «Jevne lag» deal.
 *
 * One home for the web (`TeamsAssignmentSection`, `useGameFormState`) and the
 * app's team screen (#3097 PR 5), so «Jevne lag» gives the same teams on both
 * for the same players. The deal itself is `balancedTeams`
 * (`lib/games/balancedTeams.ts`); this file decides how many teams of which
 * size it fills.
 *
 * Pure: no React, no `Intl`, import-safe for the app.
 */

import {
  allowedTeamSizes,
  defaultFlightForTeam,
  randomDrawTeamCount,
  splitIntoTeams,
} from '@/lib/games/teamFormatLimits';

/** The format flags the screen reads, as `useGameFormState` names them. */
export type TeamsScreenFormat = {
  isMatchplay: boolean;
  requiresTeams: boolean;
  isBestBall: boolean;
  isParStableford: boolean;
  isPatsome: boolean;
  isTeamMatchplay: boolean;
  isTexas: boolean;
  isAmbrose: boolean;
  isFlorida: boolean;
  isShamble: boolean;
  teamSize: number;
};

export type TeamsPartsState = TeamsScreenFormat & {
  selectedPlayerIds: readonly string[];
  /** Best ball: every player is on a full pair (`validateTeamSizeFormat` + an even count). */
  teamsComplete: boolean;
  /** #3199: a cup stores flight 1 for everyone, so best ball has no flights part there. */
  isCupMatch?: boolean;
};

/**
 * Which of the four parts (sides / team grid / flights / tee per player) the
 * screen shows. The web's section and `teamsAssignmentHasContent` read it, and
 * so does the app's team screen.
 */
export function teamsAssignmentParts(state: TeamsPartsState): {
  sides: boolean;
  teams: boolean;
  flights: boolean;
  tee: boolean;
} {
  const n = state.selectedPlayerIds.length;
  return {
    sides: state.isMatchplay && n > 0,
    teams:
      state.requiresTeams &&
      ((state.isBestBall && n >= 2) ||
        (state.isParStableford && n >= 2) ||
        (state.isTexas && n >= state.teamSize) ||
        (state.isAmbrose && n >= state.teamSize) ||
        (state.isFlorida && n >= state.teamSize) ||
        (state.isShamble && n >= state.teamSize) ||
        (state.isPatsome && n >= 2) ||
        (state.isTeamMatchplay && n >= 2)),
    flights: state.isBestBall && state.teamsComplete && !state.isCupMatch,
    // #2437: the publish guard checks every selected player's category in
    // every format, so the category choice exists wherever players are
    // picked. Best ball carries it in the flights part, except in a cup.
    tee: n > 0 && (!state.isBestBall || state.isCupMatch === true),
  };
}

/**
 * The formats with «Trekk tilfeldig» (#2012): best ball, par-stableford and
 * the scramble family.
 */
export function drawsRandomTeams(f: TeamsScreenFormat): boolean {
  return f.isBestBall || f.isParStableford || f.isTexas || f.isAmbrose || f.isFlorida || f.isShamble;
}

/**
 * The team sizes «Trekk tilfeldig» deals, or `null` when the button is off:
 * not a draw format, or a count that leaves a leftover or needs more teams
 * than the cap allows (`randomDrawTeamCount`). `allowed` is
 * `allowedTeamSizes(mode, teamSize, shambleCount)`.
 */
export function randomDrawSizes(
  f: TeamsScreenFormat,
  playerCount: number,
  allowed: ReadonlySet<number>,
): number[] | null {
  if (!drawsRandomTeams(f)) return null;
  if (randomDrawTeamCount(f.teamSize, playerCount, allowed) === null) return null;
  return splitIntoTeams(playerCount, f.teamSize, allowed);
}

/**
 * The team sizes «Jevne lag» (#2478) fills: the draw's split for the six draw
 * formats, pairs for patsome (four or more players, an even count under the
 * cap), and two sides of two for team matchplay. `null` while the count does
 * not split, so the button and the deal agree.
 */
export function balanceTeamSizes(
  f: TeamsScreenFormat,
  playerCount: number,
  allowed: ReadonlySet<number>,
): number[] | null {
  const drawn = randomDrawSizes(f, playerCount, allowed);
  if (drawn !== null) return drawn;
  if (f.isPatsome) {
    const pairs = allowedTeamSizes('patsome', 2);
    return playerCount >= 4 &&
      splitIntoTeams(playerCount, 2, pairs) !== null &&
      randomDrawTeamCount(2, playerCount) !== null
      ? splitIntoTeams(playerCount, 2, pairs)
      : null;
  }
  if (f.isTeamMatchplay && playerCount === 4) return [2, 2];
  return null;
}

/**
 * The flight a player on a team is published with (the web's `orderedPayload`,
 * #3097): par-stableford, the scramble formats but Florida, patsome and team
 * matchplay go out with flight = team. Best ball and Florida keep the flight
 * the wizard holds for the player, else the team's default (two pairs per
 * flight, `defaultFlightForTeam`). The web and the app's payload read it here.
 */
export function publishedFlight(
  f: Pick<TeamsScreenFormat, 'isParStableford' | 'isTexas' | 'isAmbrose' | 'isShamble' | 'isPatsome' | 'isTeamMatchplay'>,
  team: number,
  chosenFlight: number | null | undefined,
): number {
  if (f.isParStableford || f.isTexas || f.isAmbrose || f.isShamble || f.isPatsome || f.isTeamMatchplay) {
    return team;
  }
  return chosenFlight ?? defaultFlightForTeam(team);
}
