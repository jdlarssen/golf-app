import 'server-only';
import { tornyUserAgent } from '@/lib/http/tornyUserAgent';
import { courseNameMatch } from './courseNameMatch';
import osmGolfCoursesNo from './osmGolfCoursesNo.json';

/**
 * Where a course lies, looked up on its name (#2464).
 *
 * First the list of Norway's golf courses from OpenStreetMap
 * (osmGolfCoursesNo.json, refreshed by hand). Without a hit there: Nominatim,
 * `q=<name>`, then `q=<name> golf` when the name has no «golf». Only a
 * `leisure=golf_course` whose name passes `courseNameMatch` counts.
 *
 * Nominatim's terms (operations.osmfoundation.org/policies/nominatim, read
 * 20.12): at most 1 call a second for the whole app, our own User-Agent, and
 * answers kept on our side. lib/geo/coursePosition.ts keeps the answer on the
 * course and looks a name up once; the pause below keeps the second query a
 * second after the first. The address is one constant, so the service can be
 * swapped without a new app version: the app never calls it.
 *
 * Every failure is `null` and one `console.warn`, never a thrown error: a
 * missing place only means no weather line.
 */

export const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
const TIMEOUT_MS = 3000;
const PAUSE_BETWEEN_CALLS_MS = 1100;

export type GeocodedCourse = {
  lat: number;
  lng: number;
  /** The course's name on the map. */
  placeName: string;
  source: 'list' | 'nominatim';
};

type NominatimPlace = {
  category?: string;
  type?: string;
  name?: string;
  lat?: string;
  lon?: string;
  namedetails?: { name?: string };
};

export type GeocodeDeps = {
  fetch: typeof fetch;
  pause: (ms: number) => Promise<void>;
};

const defaultDeps: GeocodeDeps = {
  fetch: (...args) => fetch(...args),
  pause: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

/** At most 4 decimals: MET refuses more, and 11 m is closer than a golf course needs. */
export function round4(n: number): number {
  return Math.round(n * 1e4) / 1e4;
}

/** `null` when the answer could not be read; an empty list when there was no place. */
async function searchNominatim(query: string, deps: GeocodeDeps): Promise<NominatimPlace[] | null> {
  const url = `${NOMINATIM_SEARCH_URL}?${new URLSearchParams({
    q: query,
    format: 'jsonv2',
    namedetails: '1',
    limit: '10',
  })}`;
  try {
    const res = await deps.fetch(url, {
      headers: { 'User-Agent': tornyUserAgent(), Accept: 'application/json' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!res.ok) {
      console.warn(`[geocodeCourse] Nominatim answered ${res.status}`);
      return null;
    }
    const body: unknown = await res.json();
    if (!Array.isArray(body)) {
      console.warn('[geocodeCourse] Nominatim answer is not a list');
      return null;
    }
    return body as NominatimPlace[];
  } catch (error) {
    console.warn('[geocodeCourse] Nominatim failed', error instanceof Error ? error.message : error);
    return null;
  }
}

function pickGolfCourse(name: string, places: NominatimPlace[]): GeocodedCourse | null {
  const candidates = places
    .filter((p) => p.category === 'leisure' && p.type === 'golf_course')
    .map((p) => ({ name: p.namedetails?.name ?? p.name ?? '', lat: Number(p.lat), lng: Number(p.lon) }))
    .filter((p) => p.name && Number.isFinite(p.lat) && Number.isFinite(p.lng));
  const hit = courseNameMatch(name, candidates);
  return hit ? { lat: round4(hit.lat), lng: round4(hit.lng), placeName: hit.name, source: 'nominatim' } : null;
}

export async function geocodeCourse(name: string, deps: GeocodeDeps = defaultDeps): Promise<GeocodedCourse | null> {
  const listed = courseNameMatch(name, osmGolfCoursesNo);
  if (listed) {
    return { lat: round4(listed.lat), lng: round4(listed.lng), placeName: listed.name, source: 'list' };
  }

  const first = await searchNominatim(name, deps);
  if (first === null) return null;
  const hit = pickGolfCourse(name, first);
  if (hit || /golf/i.test(name)) return hit;

  await deps.pause(PAUSE_BETWEEN_CALLS_MS);
  const second = await searchNominatim(`${name} golf`, deps);
  return second === null ? null : pickGolfCourse(name, second);
}
