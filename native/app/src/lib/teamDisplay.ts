// #2479: what a team is called in the app. The name the organiser gave the team
// (`games.team_names`, in the bundle as `teamNames`), else «Lag N», the web's
// `leaderboard.common.teamLabel`. The rule is the shared `teamDisplayName`; this
// file only binds it to the bundle and the app's copy.
import { teamDisplayName } from '../../../../lib/games/teamNames';
import type { BundleGame } from '../data/gameBundle';
import { BOARD_COMMON_TEXT } from './boardCopy';
import { formatMessage } from './kavalkadeCopy';

/** «Lag 3». */
export function fallbackTeamName(teamNumber: number): string {
  return formatMessage(BOARD_COMMON_TEXT.teamLabel, { number: teamNumber });
}

/** Team number → the team's name, «Lag N» when it has none. */
export function teamNameOf(
  game: Pick<BundleGame, 'teamNames'> | null | undefined,
): (teamNumber: number) => string {
  const names = game?.teamNames;
  return (teamNumber) => teamDisplayName(names, teamNumber, fallbackTeamName);
}
