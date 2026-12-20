/**
 * The list of course places the owner approves (#2464).
 *
 * Migration 0269 stamps every course that existed as looked up, so the server
 * never looks one up by itself. This script finds their places on the name,
 * the same way the server does for a new course (`geocodeCourse`), and shows
 * the list. Nothing is written without `--apply`.
 *
 *   # The list (default, reads only):
 *   npx tsx --env-file=.env.staging.local --tsconfig scripts/tsconfig.json \
 *     scripts/geo/backfill-course-positions.ts
 *
 *   # Write the places of the chosen courses:
 *   npx tsx --env-file=.env.staging.local --tsconfig scripts/tsconfig.json \
 *     scripts/geo/backfill-course-positions.ts --apply --ids <id>,<id>
 *
 * Staging first, always. Against production the list is read by the
 * orchestrator after merge and shown to the owner; `--apply --prod` runs only
 * after the owner's written yes, for the rows he accepted, and the prod
 * firewall (#1074) asks for it. `--tsconfig scripts/tsconfig.json` maps
 * `server-only` to the stub (see scripts/tsconfig.json).
 *
 * Nominatim allows 1 call a second for the whole app: calls here are at least
 * 1.2 s apart. Courses found in the Norwegian list make no call.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { geocodeCourse, type GeocodedCourse } from '@/lib/geo/geocodeCourse';
import { computeGreenCenter } from '@/lib/geo/greenCenter';
import { haversineMeters, type LatLng } from '@/lib/geo/distance';
import { expectAffected } from '@/lib/supabase/affectedRows';
import { scriptTargetRefusal, supabaseTargetOf } from '@/lib/supabaseTarget';

const { version } = JSON.parse(readFileSync(path.resolve('package.json'), 'utf-8')) as { version: string };
process.env.NEXT_PUBLIC_APP_VERSION ||= version;

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const wantProd = args.includes('--prod');
const idsArg = args[args.indexOf('--ids') + 1];
const ids = args.includes('--ids') && idsArg ? idsArg.split(',').map((s) => s.trim()).filter(Boolean) : [];

const NOMINATIM_GAP_MS = 1200;
let lastCall = 0;
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** fetch with at least 1.2 s since the last call. */
async function spacedFetch(...fetchArgs: Parameters<typeof fetch>): Promise<Response> {
  const wait = lastCall + NOMINATIM_GAP_MS - Date.now();
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
  return fetch(...fetchArgs);
}

async function main() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set');
  if (apply) {
    const refusal = scriptTargetRefusal({ url, wantProd });
    if (refusal) throw new Error(refusal);
    if (ids.length === 0) throw new Error('--apply needs --ids <id>,<id>: only the courses the owner accepted');
  }
  console.log(`[backfill-course-positions] ${apply ? 'writing to' : 'reading'} ${supabaseTargetOf(url)} (${new URL(url).host})`);
  const admin = createClient<Database>(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  const { data: courses, error } = await admin
    .from('courses')
    .select('id, name, lat, lng')
    .order('name');
  if (error) throw new Error(error.message);
  const todo = courses.filter((c) => c.lat === null && (!apply || ids.includes(c.id)));
  if (apply && todo.length !== ids.length) {
    throw new Error(`--ids names ${ids.length} courses, ${todo.length} of them exist without a place`);
  }

  const rows: Array<{ course: (typeof todo)[number]; found: GeocodedCourse | null; games: number; greensKm: string }> = [];
  for (const course of todo) {
    const found = await geocodeCourse(course.name, { fetch: spacedFetch, pause: async () => {} });
    const { count } = await admin.from('games').select('id', { count: 'exact', head: true }).eq('course_id', course.id);
    const { data: pins } = await admin.from('green_pins').select('hole_number, lat, lng').eq('course_id', course.id);
    let greensKm = '';
    if (found && pins?.length) {
      const byHole = new Map<number, LatLng[]>();
      for (const p of pins) byHole.set(p.hole_number, [...(byHole.get(p.hole_number) ?? []), p]);
      const centre = computeGreenCenter(
        [...byHole.values()].map(computeGreenCenter).filter((c): c is LatLng => c !== null),
      );
      if (centre) greensKm = (haversineMeters(centre, found) / 1000).toFixed(1);
    }
    rows.push({ course, found, games: count ?? 0, greensKm });
  }

  console.log('\n| Bane | Funnet sted | Koordinater | Kilde | Spill | Km til greenene | id |');
  console.log('|---|---|---|---|---|---|---|');
  for (const { course, found, games, greensKm } of rows) {
    console.log(
      `| ${course.name} | ${found?.placeName ?? '(ingen treff)'} | ${found ? `${found.lat}, ${found.lng}` : ''} | ${
        found ? (found.source === 'list' ? 'lokal liste' : 'Nominatim') : ''
      } | ${games} | ${greensKm} | ${course.id} |`,
    );
  }
  const hits = rows.filter((r) => r.found).length;
  console.log(`\n${hits} av ${rows.length} baner uten sted fikk treff.`);

  if (!apply) return;
  for (const { course, found } of rows) {
    if (!found) {
      console.log(`[skip] ${course.name}: no hit, nothing written`);
      continue;
    }
    const [row] = expectAffected(
      await admin
        .from('courses')
        .update({ lat: found.lat, lng: found.lng, position_source: 'osm', position_checked_at: new Date().toISOString() })
        .eq('id', course.id)
        .is('lat', null)
        .select('id, lat, lng, position_source'),
      `backfill ${course.id}`,
    );
    console.log(`[written] ${course.name}: ${row.lat}, ${row.lng} (${row.position_source})`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
