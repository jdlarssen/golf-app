/**
 * Who tees off in foursomes (#218), for the web and the app. The partners take
 * turns for the whole match, counted from the match's first hole: a match over
 * 10–18 starts on hole 10, so the one chosen there has 10, 12, 14, 16 and 18
 * (#3198).
 */

import type { HoleRange } from '../scoring/holeSegment';
import { firstHoleForRange, positionInRange } from './holeScope';

/** The side is asked who tees off on the match's first hole. */
export function asksForTeeStarter(holeNumber: number, range: HoleRange): boolean {
  return holeNumber === firstHoleForRange(range);
}

/** True on the holes of the one the side chose, false on the partner's. */
export function isTeeStartersHole(holeNumber: number, range: HoleRange): boolean {
  return positionInRange(holeNumber, range) % 2 === 1;
}
