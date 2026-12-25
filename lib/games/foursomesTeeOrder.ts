/**
 * Who tees off in foursomes (#218), for the web and the app. The partners take
 * turns for the whole match, from the one the side chose on its first hole: a
 * match over 10–18 starts on hole 10, so the one chosen there has 10, 12, 14, 16
 * and 18 (#3198).
 *
 * The stored player (`games.foursomes_side{1,2}_tee_starter_user_id`, and the
 * app's queue) always means "tees off on the odd holes", whatever hole the
 * question was about. App builds that are already installed read it that way.
 */

import type { HoleRange } from '../scoring/holeSegment';
import { firstHoleForRange } from './holeScope';

/** The side is asked who tees off on the match's first hole. */
export function asksForTeeStarter(holeNumber: number, range: HoleRange): boolean {
  return holeNumber === firstHoleForRange(range);
}

/** True on the holes of the stored player, false on the partner's. */
export function isTeeStartersHole(holeNumber: number): boolean {
  return holeNumber % 2 === 1;
}

/** The player to store when `chosen` tees off on `holeNumber`: on an even hole, the partner has the odd ones. */
export function teeStarterToStore(
  chosen: string,
  holeNumber: number,
  partnerIds: readonly string[],
): string {
  if (isTeeStartersHole(holeNumber)) return chosen;
  return partnerIds.find((id) => id !== chosen) ?? chosen;
}
