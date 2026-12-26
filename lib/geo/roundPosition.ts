import type { LatLng } from './distance';

const round2 = (n: number) => Math.round(n * 100) / 100;

/**
 * A player's position from the course, rounded to 2 decimals (about 1 km):
 * enough for the weather and for the 3 km limit in `resolveCoursePosition`.
 * The app rounds before it sends, and the server rounds before it stores.
 */
export function roundPosition(position: LatLng): LatLng {
  return { lat: round2(position.lat), lng: round2(position.lng) };
}
