// #3209: Byttelag i et spill, regnet av bundelen og slagene på telefonen. Hjem,
// hullsiden og tavla spør her, så de tre aldri er uenige.
import {
  mixedRoundHoleLine,
  mixedRoundHomeLine,
  mixedRoundMissingScoreHint,
  mixedRoundSeatLine,
  type MixedRoundTextOptions,
} from '../../../../lib/leaderboard/mixedRoundText';
import { mixedRoundStrokesOnHole, type MixedRoundResult } from '../../../../lib/scoring/modes/mixedRound';
import type { LocalScore } from '../data/db';
import type { GameBundle } from '../data/gameBundle';
import { shortNameLookup } from './leaderboardModel';
import { unknownSetupLine, type MiniCupHole } from './miniCupGame';
import { mixedRoundT } from './mixedRoundCopy';
import { computeGameLeaderboard, hasUnknownSetup } from './scoringContext';

/** Språket og navnene, som hullsiden og tavla skriver dem. */
const textOptions = (bundle: Pick<GameBundle, 'players'>): MixedRoundTextOptions => ({
  t: mixedRoundT,
  nameOf: shortNameLookup(bundle.players),
});

/** Runden. `null` når det ikke er Byttelag, og når den ikke kan regnes. */
function mixedRoundResultFor(bundle: GameBundle, scores: readonly LocalScore[]): MixedRoundResult | null {
  if (bundle.game.gameMode !== 'mixed_round') return null;
  const outcome = computeGameLeaderboard(bundle, scores);
  return outcome.ok && outcome.result.kind === 'mixed_round' ? outcome.result : null;
}

/** Plassen og poengene på Hjem-kortet. */
export function mixedRoundHomeLineFor(bundle: GameBundle, scores: readonly LocalScore[], userId: string) {
  const result = mixedRoundResultFor(bundle, scores);
  return result && mixedRoundHomeLine(result, { t: mixedRoundT, userId });
}

/** Det hullsiden viser av Byttelag, med hintet under radene. */
export interface MixedRoundHole extends MiniCupHole {
  hint: string | null;
}

/** `null` når spillet ikke er Byttelag. */
export function mixedRoundHoleFor(
  bundle: GameBundle,
  scores: readonly LocalScore[],
  opts: { userId: string; holeNumber: number; standingsHidden: boolean },
): MixedRoundHole | null {
  if (bundle.game.gameMode !== 'mixed_round') return null;
  const result = mixedRoundResultFor(bundle, scores);
  const { userId, holeNumber } = opts;
  if (result === null) {
    return {
      line: hasUnknownSetup(bundle.game) ? unknownSetupLine(bundle, userId) : null,
      seatLine: () => null,
      strokes: () => null,
      hint: null,
    };
  }
  const entered = new Set(
    scores.filter((s) => s.holeNumber === holeNumber && s.strokes != null).map((s) => s.userId),
  );
  const text = { ...textOptions(bundle), hasScore: (seat: string) => entered.has(seat) };
  return {
    line: mixedRoundHoleLine(result, { ...text, ...opts }),
    seatLine: (seat) => mixedRoundSeatLine(result, { ...text, userId: seat, viewerId: userId, holeNumber }),
    strokes: (seat) => mixedRoundStrokesOnHole(result, seat, holeNumber),
    hint: mixedRoundMissingScoreHint(result, { ...text, userId, holeNumber }),
  };
}
