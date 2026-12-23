// #3174: en match på et rundekort, delt av tekst-testen og skjermtestene.
import type { RoundCardMatch } from '../../../../lib/cup/matchStanding';

export function roundMatch(
  gameMode: string,
  from: number,
  to: number,
  side1: string[],
  side2: string[],
  handicaps: Record<string, number> = {},
): RoundCardMatch {
  const player = (team: 1 | 2) => (userId: string) => ({
    userId,
    team,
    courseHandicap: handicaps[userId] ?? 0,
    rawCourseHandicap: handicaps[userId] ?? 0,
    teeGender: 'mens',
    withdrawnAt: null,
  });
  return {
    id: `${gameMode}-${from}-${to}-${side2.join('-')}`,
    gameMode,
    modeConfig: {
      kind: gameMode,
      match_strokes: 'difference',
      ...(gameMode === 'fourball_matchplay' ? { allowance_pct: 100 } : {}),
    },
    holes: { from, to },
    status: 'active',
    scoreVisibility: 'live',
    winPoints: 1,
    tiePoints: 0.5,
    withdrawal: null,
    players: [...side1.map(player(1)), ...side2.map(player(2))],
  };
}
