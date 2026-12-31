/**
 * #3174: whether hole 1 follows hole 18: a round of 18 where the group has begun
 * holes 10–17 and none of 1–9. `entered` is the holes where someone in the group
 * has strokes. In every other round the delivery follows hole 18.
 */
export function holeOneIsNext(hole: number, holes: readonly number[], entered: ReadonlySet<number>): boolean {
  const begun = (from: number, to: number) => [...entered].some((h) => h >= from && h <= to);
  return hole === 18 && holes.length === 18 && begun(10, 17) && !begun(1, 9);
}
