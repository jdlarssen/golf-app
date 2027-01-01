import { groupOrder, type EnteredHoles } from './nextHole';
import type { StartType } from './startType';

/**
 * #3174: whether hole 1 follows hole 18: a round of 18 where the group started
 * on another hole than 1 and has holes left from hole 1 up to that start. In
 * every other round the delivery follows hole 18.
 *
 * `entered` is the holes where someone in the group has strokes, with the times
 * where the caller has them. The start is the one `groupOrder` finds. In a
 * shotgun it is the hole with the first stroke, so a hole skipped on the way is
 * not read as the start.
 */
export function holeOneIsNext(
  hole: number,
  holes: readonly number[],
  entered: EnteredHoles,
  startType: StartType = 'first_tee',
): boolean {
  if (hole !== 18 || holes.length !== 18) return false;
  const shotgun = startType === 'shotgun';
  // Strokes on hole 18 alone do not show a start on the back nine.
  if (!shotgun && !holes.some((h) => h > 9 && h < 18 && entered.has(h))) return false;
  const start = (shotgun ? firstEntered(entered) : undefined) ?? groupOrder(holes, startType, entered)[0];
  return holes.some((h) => h < start && !entered.has(h));
}

/** The hole with the first stroke, when every hole has a time. */
function firstEntered(entered: EnteredHoles): number | undefined {
  if (!('get' in entered)) return undefined;
  const first = Math.min(...entered.values());
  return [...entered].find(([, at]) => at === first)?.[0];
}
