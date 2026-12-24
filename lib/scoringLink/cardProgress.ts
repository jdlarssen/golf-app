import { cardOf, strokeOn, type StoredLink } from './storedLink';

const HOLES = Array.from({ length: 18 }, (_, index) => index + 1);

/** The holes where someone who has not delivered lacks strokes, in order. */
export function missingHoles(stored: StoredLink): number[] {
  const open = cardOf(stored.link)?.players.filter((player) => !player.delivered) ?? [];
  return HOLES.filter((hole) => open.some((player) => !strokeOn(stored, player.id, hole)));
}

export function totalStrokes(stored: StoredLink, playerId: string): number {
  return HOLES.reduce((sum, hole) => sum + (strokeOn(stored, playerId, hole)?.strokes ?? 0), 0);
}
