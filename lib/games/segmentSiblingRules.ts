import type { GameMode } from '@/lib/scoring/modes/types';
import { FULL_ROUND, halfForRange, rangeForSegment, type HoleRange, type RoundHalf } from '@/lib/scoring/holeSegment';
import { holeNumbersForRange } from './holeScope';
import { enteredHoles, groupOrder } from './nextHole';
import type { GameStatus } from './status';

// The pure half of the split-day sibling rules (#1441, #1466), split out of
// `segmentSibling.ts` for #2752. That file reads the database with the admin
// client and is `server-only`; the app needs the same answers on the phone,
// also offline. Nothing here reads anything.

export type SegmentSibling = {
  gameId: string;
  gameMode: GameMode;
  /** Named on the wire (`segment-sibling`), which installed apps read. */
  holeSegment: RoundHalf;
  /**
   * #1466: the acting player's own `submitted_at` on the sibling game (null =
   * not yet delivered there). Drives broModus (front9's bridge-as-primary CTA)
   * and the one-delivery cascade's "already delivered?" gate on the back9 host.
   */
  mySubmittedAt: string | null;
  /**
   * #1466: the acting player's `team_number` on the sibling game (null for
   * per-player formats / a player with no team). Drives the team-wide vs
   * own-row form of the one-delivery cascade — a greensome front9 sibling
   * delivers per team (#1453), a best-ball sibling per player.
   */
  myTeamNumber: number | null;
  /**
   * #3174: the status of the sibling game. A finished one has no hole left to
   * play. Missing in an answer from before it was sent, also one an app has
   * stored: it then counts as not finished.
   */
  status?: GameStatus;
};

/** The wire shape of `GET /api/games/{id}/segment-sibling`. */
export type SegmentSiblingResponse = { sibling: SegmentSibling | null };

const OPPOSITE_HALF: Record<RoundHalf, RoundHalf> = {
  front9: 'back9',
  back9: 'front9',
};

/** Pure: the segment a sibling lookup should search for, given the current
 *  game's own segment. Exported for direct unit coverage. */
export function oppositeSegmentHalf(half: RoundHalf): RoundHalf {
  return OPPOSITE_HALF[half];
}

/**
 * Pure: whether `game` is even eligible to have a segment sibling — a HOST
 * (never a derived match, which has no entry surface at all and is
 * explicitly out of this bridge's scope) with a real half-segment and a
 * tournament. Exported for direct unit coverage.
 */
export function isSegmentSiblingCandidate(game: {
  holeRange: HoleRange;
  sourceGameId: string | null;
  tournamentId: string | null;
}): game is {
  holeRange: HoleRange;
  sourceGameId: null;
  tournamentId: string;
} {
  return (
    game.sourceGameId == null &&
    game.tournamentId != null &&
    halfForRange(game.holeRange) != null
  );
}

/**
 * #1466 §2: broModus = front9 host + sibling exists + my back9 row is still
 * undelivered. When true the front9 «Lever» becomes the bridge to hole 10 (one
 * delivery for the whole round happens on the back9 host). Self-heals to false
 * when the sibling is delivered — a rejected front9 card after the cascade
 * brings the deliver button back.
 */
export function isBroModus(
  range: HoleRange,
  sibling: Pick<SegmentSibling, 'mySubmittedAt'> | null,
): boolean {
  return halfForRange(range) === 'front9' && sibling != null && sibling.mySubmittedAt == null;
}

/**
 * #3174: where holes 1–9 of a split cup day lead while holes 10–18 are
 * undelivered: the first open hole there, or the delivery (`deliver`) when none
 * is left. A group that went out on hole 10 ends the day on hole 9. `filled` is
 * the player's holes in the other game; null, when nobody knows them, is hole
 * 10. Null when the game delivers itself (see {@link isBroModus}).
 */
export function afterFrontNine(
  range: HoleRange,
  sibling: Pick<SegmentSibling, 'mySubmittedAt'> | null,
  filled: Iterable<number> | null,
): { holeNumber: number; deliver?: true } | null {
  if (!isBroModus(range, sibling)) return null;
  const back = rangeForSegment('back9');
  const played = new Set(filled ?? []);
  const open = holeNumbersForRange(back).find((hole) => !played.has(hole));
  return open === undefined ? { holeNumber: back.from, deliver: true } : { holeNumber: open };
}

/**
 * #3174: the holes of 1–9 a player still has open, asked from the game with
 * holes 10–18. A group may go out on hole 10, and the one delivery (#1466) locks
 * holes 1–9 too, so they come before it. `filled` is the player's holes in the
 * other game, null when nobody knows them. Empty for every other game, once
 * holes 1–9 are delivered or that game is finished. A game that has not started
 * still has its holes to play, and the one delivery would lock them empty.
 */
export function frontNineLeft(
  range: HoleRange,
  sibling: Pick<SegmentSibling, 'mySubmittedAt' | 'status'> | null,
  filled: Iterable<number> | null,
): number[] {
  if (halfForRange(range) !== 'back9' || sibling == null || sibling.mySubmittedAt != null || filled == null) return [];
  if (sibling.status === 'finished') return [];
  const played = new Set(filled);
  return holeNumbersForRange(rangeForSegment('front9')).filter((hole) => !played.has(hole));
}

/**
 * #3174: whether a full card for holes 10–18 goes on to hole 1: none of holes
 * 1–9 is played. The delivery stands under that button. Once they are begun, an
 * open hole there is one the player left behind, and the button is the delivery,
 * as on hole 18 of an ordinary round.
 */
export function frontNineNotBegun(...card: Parameters<typeof frontNineLeft>): boolean {
  return frontNineLeft(...card).length === holeNumbersForRange(rangeForSegment('front9')).length;
}

/** An undelivered card for one half of the day: the holes with strokes, and when the phone entered each. */
export type SegmentCard = {
  filled: ReadonlyMap<number, number>;
  /** When the newest stroke was saved, `-Infinity` without any. */
  newestAt: number;
};

/** {@link SegmentCard} from the strokes on the card. */
export function segmentCard(
  rows: readonly { hole_number: number; client_updated_at: string; updated_at: string }[],
): SegmentCard {
  return { filled: enteredHoles(rows), newestAt: Math.max(...rows.map((row) => Date.parse(row.updated_at))) };
}

/**
 * Whether a full card for holes 10–18 still has holes 1–9 to play: the group
 * went out on hole 10 and has one of them open. A group from hole 1 left that
 * hole behind, often because the match was over, and it waits for nothing. No
 * card: nothing to wait for. `groupOrder` says where the group started, from the
 * phone's times: strokes entered without network get the server's time in a lump.
 */
export function awaitsFrontNine(front: SegmentCard | undefined, back: ReadonlyMap<number, number>): boolean {
  if (front == null || holeNumbersForRange(rangeForSegment('front9')).every((hole) => front.filled.has(hole))) return false;
  const day = groupOrder(holeNumbersForRange(FULL_ROUND), 'first_tee', new Map([...front.filled, ...back]));
  return day[0] === rangeForSegment('back9').from;
}
