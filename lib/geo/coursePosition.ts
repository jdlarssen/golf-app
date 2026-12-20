import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { getAdminClient } from '@/lib/supabase/admin';
import type { LatLng } from './distance';
import { geocodeCourse, round4 } from './geocodeCourse';
import { computeGreenCenter } from './greenCenter';

/**
 * Where a course lies, for its weather (#2464). In this order:
 *
 * 1. The course's own place (`courses.lat/lng`), from the map or the players.
 * 2. Not looked up yet (`position_checked_at` null: a new course, or a new
 *    name, 0269): look the name up once and keep the answer on the course,
 *    hit or miss. The write only lands while the column is still null, so two
 *    calls at once look the course up at most twice and write once.
 * 3. The greens players have pinned: the median of each hole's centre.
 * 4. `null`: no weather line.
 *
 * Reads and writes with the service role: the four columns are written only
 * by the server (guard_courses_fixed_columns, 0269), and `courses` and
 * `green_pins` are world-read anyway.
 */

type Admin = SupabaseClient<Database>;

export type CoursePositionDeps = {
  admin: () => Admin;
  geocode: typeof geocodeCourse;
};

const defaultDeps: CoursePositionDeps = { admin: getAdminClient, geocode: geocodeCourse };

type CourseRow = {
  name: string;
  lat: number | null;
  lng: number | null;
  position_checked_at: string | null;
};

function ownPlace(row: CourseRow): LatLng | null {
  return row.lat != null && row.lng != null ? { lat: row.lat, lng: row.lng } : null;
}

async function readCourse(admin: Admin, courseId: string): Promise<CourseRow | null> {
  const { data, error } = await admin
    .from('courses')
    .select('name, lat, lng, position_checked_at')
    .eq('id', courseId)
    .maybeSingle();
  if (error) {
    console.warn('[coursePosition] could not read the course', error.message);
    return null;
  }
  return data;
}

/** Median of the holes' green centres, or null when no hole has a pin. */
async function greensPlace(admin: Admin, courseId: string): Promise<LatLng | null> {
  const { data, error } = await admin.from('green_pins').select('hole_number, lat, lng').eq('course_id', courseId);
  if (error || !data) return null;
  const byHole = new Map<number, LatLng[]>();
  for (const pin of data) {
    byHole.set(pin.hole_number, [...(byHole.get(pin.hole_number) ?? []), { lat: pin.lat, lng: pin.lng }]);
  }
  const holeCentres = [...byHole.values()].map(computeGreenCenter).filter((c): c is LatLng => c !== null);
  const centre = computeGreenCenter(holeCentres);
  return centre ? { lat: round4(centre.lat), lng: round4(centre.lng) } : null;
}

export async function coursePosition(
  courseId: string,
  deps: CoursePositionDeps = defaultDeps,
): Promise<LatLng | null> {
  const admin = deps.admin();
  let row = await readCourse(admin, courseId);
  if (!row) return null;

  const own = ownPlace(row);
  if (own) return own;

  if (row.position_checked_at === null) {
    const found = await deps.geocode(row.name);
    const { data, error } = await admin
      .from('courses')
      .update({
        ...(found ? { lat: found.lat, lng: found.lng, position_source: 'osm' } : {}),
        position_checked_at: new Date().toISOString(),
      })
      .eq('id', courseId)
      .is('position_checked_at', null)
      .select('name, lat, lng, position_checked_at');
    if (error) {
      console.warn('[coursePosition] could not keep the place', error.message);
      if (found) return { lat: found.lat, lng: found.lng };
    } else if (data.length === 0) {
      // Another call came first (trap 2 on purpose): its answer stands.
      row = (await readCourse(admin, courseId)) ?? row;
    } else {
      row = data[0];
    }
    const kept = ownPlace(row);
    if (kept) return kept;
  }

  return greensPlace(admin, courseId);
}
