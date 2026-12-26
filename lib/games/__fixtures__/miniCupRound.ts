import { buildMiniCupConfig } from '../miniCup';
import { stampNewGameModeConfig } from '../modeConfigEdit';
import { computeMiniCup, type MiniCupResult } from '@/lib/scoring/modes/miniCup';

/** Par 4 on holes 1–18, one stroke index per hole. */
const HOLES = Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 }));

/**
 * A minicup (#3199). a beats b and c beats d in the semifinals, 5&4. The final
 * a–c is all square unless `finalHole10` gives c a stroke more on hole 10; d
 * beats b in the bronze final. `through` cuts the round short.
 *
 * The handicaps lie so close that no match gives a stroke on holes 10–18. Scored
 * with the full handicap, c would get one on hole 10 and win the final.
 */
const HANDICAPS = { a: 8, b: 7, c: 10, d: 9 };

export function miniCupRound(
  opts: { through?: number; finalHole10?: number } = {},
): MiniCupResult {
  const front = { a: 4, b: 5, c: 4, d: 5 };
  const back = { a: 4, b: 5, c: 4, d: 4 };
  const ids = ['a', 'b', 'c', 'd'] as const;
  return computeMiniCup(stampNewGameModeConfig(buildMiniCupConfig()), {
    players: ids.map((userId, i) => ({
      userId,
      teamNumber: i + 1,
      flightNumber: 1,
      courseHandicap: HANDICAPS[userId],
    })),
    holes: HOLES,
    scores: ids.flatMap((userId) =>
      HOLES.slice(0, opts.through ?? 18).map(({ number }) => ({
        userId,
        holeNumber: number,
        gross:
          number === 10 && userId === 'c'
            ? (opts.finalHole10 ?? 4)
            : number <= 9
              ? front[userId]
              : back[userId],
      })),
    ),
  });
}
