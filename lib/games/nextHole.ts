import type { HoleRange } from '@/lib/scoring/holeSegment';
import { holeNumbersForRange } from './holeScope';
import type { StartType } from './startType';

/**
 * The segment's holes in the order a player plays them (#2286). A first-tee
 * round is the segment in hole order. In a shotgun every group starts on its
 * own hole, and the database does not store which, so the start is read off
 * the holes already played: where the shortest forward run round the segment
 * that covers all of them begins (10, 11, 13, 14 → 10; 15–18 and 1 → 15). On a
 * tie the lowest hole wins. Before any hole is played the order starts on the
 * first hole, as today.
 */
export function playOrder(
  segment: HoleRange,
  startType: StartType,
  filled: ReadonlySet<number>,
): number[] {
  return playOrderOf(holeNumbersForRange(segment), startType, filled);
}

/**
 * {@link playOrder} for a list of holes the caller already has (the app keeps
 * the game's own holes as a list). `holes` is in hole order.
 */
export function playOrderOf(
  holes: readonly number[],
  startType: StartType,
  filled: ReadonlySet<number>,
): number[] {
  if (startType !== 'shotgun') return [...holes];
  const n = holes.length;
  let start = 0;
  let shortest = Infinity;
  for (let i = 0; i < n; i++) {
    if (!filled.has(holes[i])) continue;
    let span = 0;
    for (let d = 0; d < n; d++) if (filled.has(holes[(i + d) % n])) span = d;
    if (span < shortest) {
      shortest = span;
      start = i;
    }
  }
  return [...holes.slice(start), ...holes.slice(0, start)];
}

/**
 * The next hole a player should enter: the first hole of the segment without a
 * score, or `null` when every hole is filled (the next stop is «Lever
 * scorekort»). `filled` is the hole numbers that already have a score, as the
 * caller counts them (the Home card uses the team captain's rows, the live
 * board the player's own).
 *
 * #2253: the one home for the rule, lifted unchanged out of
 * `getActiveGameCardData` so the Home card and the board's strip cannot send a
 * player to different holes. #2286: a shotgun round walks `playOrder`.
 *
 * #3174: `locked` is the holes a teammate's delivery has closed
 * (`holesLockedByTeam`). They are never the next one, and they do not count as
 * played: the group's own start is read off the entered holes alone.
 */
export function nextUnfilledHole(
  segment: HoleRange,
  filled: ReadonlySet<number>,
  startType: StartType = 'first_tee',
  locked?: ReadonlySet<number>,
): number | null {
  return nextUnfilledHoleOf(holeNumbersForRange(segment), filled, startType, locked);
}

/** The holes with strokes, and the time of the first stroke on each where the caller has it. */
export type EnteredHoles = ReadonlySet<number> | ReadonlyMap<number, number>;

/** {@link EnteredHoles} with times, from the strokes of a whole group. A row without a time gives `NaN`. */
export function enteredHoles(
  rows: Iterable<{ hole_number: number; client_updated_at?: string | null }>,
): ReadonlyMap<number, number> {
  const first = new Map<number, number>();
  for (const row of rows) {
    const at = Date.parse(row.client_updated_at ?? '');
    first.set(row.hole_number, Math.min(first.get(row.hole_number) ?? Infinity, at));
  }
  return first;
}

/**
 * The holes in the order the group plays them: the one place that says where a
 * group started. A shotgun is {@link playOrderOf}. A group may also go out on
 * hole 10 in a round that is not marked (#3174): it has strokes on the back
 * nine and none on the front nine, or its first stroke was on the back nine and
 * that order leaves no more holes empty on the way than hole order does. A group
 * from hole 1 that entered 10–12 first, or corrected 1–9 later, is still from
 * hole 1. Without the times, strokes on both nines give hole order.
 *
 * `entered` is the strokes of the whole group. A player who joins a group on
 * hole 10 did not start there.
 */
export function groupOrder(
  holes: readonly number[],
  startType: StartType,
  entered: EnteredHoles,
): number[] {
  if (startType === 'shotgun') return playOrderOf(holes, startType, new Set(entered.keys()));
  const front = holes.filter((h) => h < 10);
  const back = holes.filter((h) => h >= 10);
  const first = (nine: readonly number[]) =>
    Math.min(...nine.filter((h) => entered.has(h)).map((h) => ('get' in entered ? (entered.get(h) ?? NaN) : NaN)));
  const emptyOnTheWay = (order: readonly number[]) =>
    order.slice(0, order.findLastIndex((h) => entered.has(h))).filter((h) => !entered.has(h)).length;
  const tenFirst = [...back, ...front];
  const fromTen =
    back.some((h) => entered.has(h)) &&
    (!front.some((h) => entered.has(h)) ||
      (first(back) < first(front) && emptyOnTheWay(tenFirst) <= emptyOnTheWay(holes)));
  return fromTen ? tenFirst : [...holes];
}

/**
 * {@link nextUnfilledHole} for a list of holes: the app's «Fortsett runden»
 * button and its ticket read this, so they walk a shotgun round the same way.
 */
export function nextUnfilledHoleOf(
  holes: readonly number[],
  filled: ReadonlySet<number>,
  startType: StartType = 'first_tee',
  locked?: ReadonlySet<number>,
): number | null {
  const holeNumbers = groupOrder(holes, startType, filled);
  if (filled.size >= holeNumbers.length) return null;
  return holeNumbers.find((h) => !filled.has(h) && !locked?.has(h)) ?? null;
}
