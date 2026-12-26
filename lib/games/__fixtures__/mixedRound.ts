import { computeMixedRound, type MixedRoundResult } from '@/lib/scoring/modes/mixedRound';
import { buildMixedRoundConfig, type MixedRoundConfig } from '../mixedRound';

/**
 * Byttelag (#3209): singles on holes 1–9, hole 9 for two points, then all
 * against all. A meets B, and C meets D. A level hole in singles gives half.
 */
export const MIXED_ROUND_SETUP: MixedRoundConfig = buildMixedRoundConfig({
  parts: [
    { from: 1, to: 8, game: 'singles', pairing: '12-34', per: 'hole', tie: 'half', points: 1 },
    { from: 9, to: 9, game: 'singles', pairing: '12-34', per: 'hole', tie: 'half', points: 2 },
    { from: 10, to: 18, game: 'all', per: 'hole', tie: 'none', points: 1 },
  ],
});

const PLAYERS = ['a', 'b', 'c', 'd'] as const;

/** Who has a five on which hole. Everything else is a four. */
const LOST: Record<(typeof PLAYERS)[number], number[]> = {
  a: [7, 8],
  b: [1, 2, 3, 4, 5, 9],
  c: [1, 2],
  d: [9],
};

export const MIXED_ROUND_SCORES = PLAYERS.flatMap((userId) =>
  Array.from({ length: 18 }, (_, i) => ({
    userId,
    holeNumber: i + 1,
    gross: LOST[userId].includes(i + 1) ? 5 : 4,
  })),
);

/**
 * The round: A has 7.5 points, C and D have 5 each and B 2.5. C lost two holes to
 * D and D one to C, so only the points can put them on the same place.
 */
export function mixedRoundResult(
  opts: { withdrawn?: string[]; through?: number } = {},
): MixedRoundResult {
  return computeMixedRound(MIXED_ROUND_SETUP, {
    players: PLAYERS.map((userId, i) => ({
      userId,
      teamNumber: i + 1,
      flightNumber: 1,
      courseHandicap: 0,
    })),
    holes: Array.from({ length: 18 }, (_, i) => ({ number: i + 1, par: 4, strokeIndex: i + 1 })),
    scores: MIXED_ROUND_SCORES.filter((s) => s.holeNumber <= (opts.through ?? 18)),
    withdrawnUserIds: opts.withdrawn ?? [],
  });
}
