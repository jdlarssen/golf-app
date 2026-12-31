import { groupOrder } from '@/lib/games/nextHole';
import { holeOneIsNext } from '@/lib/games/holeOneIsNext';
import { rowOwner, rowsOn } from './cardRows';
import { cardOf, strokeOn, type StoredLink } from './storedLink';

const HOLES = Array.from({ length: 18 }, (_, index) => index + 1);

/**
 * The holes where someone who has not delivered lacks strokes, in order. A team
 * hole a delivery has locked still counts: the open cards on the team go in
 * without it.
 */
export function missingHoles(stored: StoredLink): number[] {
  const card = cardOf(stored.link);
  if (!card) return [];
  return HOLES.filter((hole) =>
    rowsOn(card, hole).some((row) => !row.finished && !strokeOn(stored, row.ownerId, hole)),
  );
}

/** Whether hole 1 follows this hole: the group has the first nine left, and a card is open there (#3174). */
export function goesOnToHoleOne(stored: StoredLink, hole: number): boolean {
  const card = cardOf(stored.link);
  if (!card || rowsOn(card, 1).every((row) => row.delivered)) return false;
  const entered = HOLES.filter((h) => rowsOn(card, h).some((row) => strokeOn(stored, row.ownerId, h)));
  return holeOneIsNext(hole, HOLES, new Set(entered));
}

/**
 * The hole the page opens on: the next one the group lacks strokes on, in the
 * order it plays. Hole 1 when none is missing.
 */
export function nextOpenHole(stored: StoredLink): number {
  const card = cardOf(stored.link);
  const missing = missingHoles(stored);
  const entered = card
    ? HOLES.filter((hole) => rowsOn(card, hole).some((row) => strokeOn(stored, row.ownerId, hole)))
    : [];
  return groupOrder(HOLES, 'first_tee', new Set(entered)).find((hole) => missing.includes(hole)) ?? 1;
}

/**
 * The holes to enter again after a change of the round, while a row that is not
 * locked lacks a number there. Not `missingHoles`: it can wait for a row that is
 * locked, and nobody can enter a stroke on that one.
 */
export function redoHoles(stored: StoredLink): number[] {
  const card = cardOf(stored.link);
  if (!card) return [];
  return HOLES.filter(
    (hole) =>
      stored.redo?.includes(hole) &&
      rowsOn(card, hole).some((row) => !row.delivered && !strokeOn(stored, row.ownerId, hole)),
  );
}

/** The numbers on these players' cards, hole by hole, to tell whether two cards are the same. */
export function numbersOn(stored: StoredLink, playerIds: readonly string[]): string {
  const card = cardOf(stored.link);
  return playerIds
    .flatMap((id) => HOLES.map((hole) => strokeOn(stored, card ? rowOwner(card, id, hole) : id, hole)?.strokes ?? '-'))
    .join();
}

/** The sum on a player's card, with the team's strokes where the team shares a ball. */
export function totalStrokes(stored: StoredLink, playerId: string): number {
  const card = cardOf(stored.link);
  return HOLES.reduce(
    (sum, hole) => sum + (strokeOn(stored, card ? rowOwner(card, playerId, hole) : playerId, hole)?.strokes ?? 0),
    0,
  );
}
