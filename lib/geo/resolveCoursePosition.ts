/**
 * How players' reports confirm or correct a course's place (#2464 part 3) —
 * pure TS (Type A). The limits live only here.
 *
 * - No place yet: the reports' median becomes the place (one player is enough).
 * - A place from the map (or any place) with reports within 3 km: confirmed,
 *   and the place becomes the median of those near reports.
 * - A place from the map with no report within 3 km: it moves only when
 *   2 players more than 5 km away are within 3 km of each other; their median
 *   becomes the place. A report between 3 and 5 km away changes nothing.
 * - A place the players set is never moved by far reports.
 *
 * `null` = no change.
 */

import { haversineMeters, type LatLng } from './distance';

export const CONFIRM_RADIUS_M = 3000;
export const CORRECT_AFTER_M = 5000;
export const PLAYERS_TO_CORRECT = 2;

export type CoursePlace = LatLng & { source: 'osm' | 'players' | null };

const round4 = (n: number) => Math.round(n * 1e4) / 1e4;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function medianPlace(points: LatLng[]): { lat: number; lng: number; source: 'players' } {
  return { lat: round4(median(points.map((p) => p.lat))), lng: round4(median(points.map((p) => p.lng))), source: 'players' };
}

export function resolveCoursePosition(
  place: CoursePlace | null,
  reports: readonly LatLng[],
): { lat: number; lng: number; source: 'players' } | null {
  if (reports.length === 0) return null;
  if (!place) return medianPlace([...reports]);

  const nearby = reports.filter((r) => haversineMeters(place, r) <= CONFIRM_RADIUS_M);
  if (nearby.length > 0) return medianPlace(nearby);
  if (place.source === 'players') return null;

  const far = reports.filter((r) => haversineMeters(place, r) > CORRECT_AFTER_M);
  let best: LatLng[] = [];
  for (const r of far) {
    const group = far.filter((o) => haversineMeters(r, o) <= CONFIRM_RADIUS_M);
    if (group.length > best.length) best = group;
  }
  return best.length >= PLAYERS_TO_CORRECT ? medianPlace(best) : null;
}
