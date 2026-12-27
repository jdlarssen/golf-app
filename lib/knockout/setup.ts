// A knockout for more than four players, over two rounds (#3199). Every ball is
// four players on one card, and an ordinary mini_cup game (`lib/games/miniCup.ts`).
//
// This module owns what the organiser can choose for the whole knockout. The
// database holds the same lists as CHECKs on `knockouts` and `knockout_balls`
// (0289), and `setupDbCheck.test.ts` keeps the two alike (AGENTS.md trap 4).
//
// Pure file, no server imports: the app bundles it through Metro.
import { MINI_CUP_PLAYERS } from '@/lib/games/miniCup';

/** How many can play. Four play one round, and have no row in `knockouts`. */
export const KNOCKOUT_SIZES = [8, 16] as const;
export type KnockoutSize = (typeof KNOCKOUT_SIZES)[number];

export const KNOCKOUT_ROUNDS = [1, 2] as const;
export type KnockoutRound = (typeof KNOCKOUT_ROUNDS)[number];

/** How round 1 came to be. `manual`: two or more names were swapped after the draw. */
export const KNOCKOUT_DRAWS = ['random', 'handicap', 'manual'] as const;
export type KnockoutDraw = (typeof KNOCKOUT_DRAWS)[number];

/** Who plays round 2: everybody, each for a place, or only the top four. */
export const KNOCKOUT_ROUND2_FOR = ['all', 'top_four'] as const;
export type KnockoutRound2For = (typeof KNOCKOUT_ROUND2_FOR)[number];
export const KNOCKOUT_DEFAULT_ROUND2_FOR: KnockoutRound2For = 'all';

/** The balls in one round. */
export function knockoutBallCount(
  size: KnockoutSize,
  round: KnockoutRound,
  round2For: KnockoutRound2For,
): number {
  return round === 2 && round2For === 'top_four' ? 1 : size / MINI_CUP_PLAYERS;
}
