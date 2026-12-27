// How many players a whole knockout can have (#3199). This is not how many a ball
// has: `START_COUNT_RANGES.mini_cup` and `fitsPlayerCount` say four for a ball,
// and the web, which only makes one ball, goes on using them.
//
// Pure file, no server imports: the app bundles it through Metro.
import type { GameMode } from '@/lib/scoring/modes/types';
import { fitsPlayerCount } from '@/lib/wizard/fitsPlayerCount';
import { BALL_PLAYERS, KNOCKOUT_SIZES, type KnockoutSize } from './setup';

export type KnockoutPlayers = typeof BALL_PLAYERS | KnockoutSize;

/** Four, and the sizes both the server allows and this build knows. */
export function playerCountChoices(allowedByServer: readonly number[]): readonly KnockoutPlayers[] {
  return [BALL_PLAYERS, ...KNOCKOUT_SIZES.filter((size) => allowedByServer.includes(size))];
}

/** The rule for the list of formats: a knockout fits its own sizes, every other format as before. */
export function knockoutFitsCount(choices: readonly KnockoutPlayers[]) {
  return (mode: GameMode, count: number): boolean =>
    mode === 'mini_cup' ? choices.some((choice) => choice === count) : fitsPlayerCount(mode, count);
}
