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
 *   # Write the places the owner accepted, exactly as the list showed them:
 *   npx tsx --env-file=.env.staging.local --tsconfig scripts/tsconfig.json \
 *     scripts/geo/backfill-course-positions.ts --apply --set '<id>:<lat>,<lng>;<id>:<lat>,<lng>'
 *
 * The list ends with the `--set` value for every hit; drop the rows the
 * owner said no to. `--apply` writes those numbers and looks nothing up, so
 * what lands is what the owner saw.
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
const setArg = args.includes('--set') ? args[args.indexOf('--set') + 1] ?? '' : '';

/** `<id>:<lat>,<lng>;…` → the places to write; throws on anything else. */
function parseSet(value: string): Array<{ id: string; lat: number; lng: number }> {
  return value
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = /^([0-9a-f-]{36}):(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)$/i.exec(part);
      const lat = Number(m?.[2]);
      const lng = Number(m?.[3]);
      if (!m || Math.abs(lat) > 90 || Math.abs(lng) > 180) throw new Error(`--set: cannot read «${part}»`);
      return { id: m[1], lat, lng };
    });
}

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
  }
  console.log(`[backfill-course-positions] ${apply ? 'writing to' : 'reading'} ${supabaseTargetOf(url)} (${new URL(url).host})`);
  const admin = createClient<Database>(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  if (apply) {
    const places = parseSet(setArg);
    if (places.length === 0) throw new Error("--apply needs --set '<id>:<lat>,<lng>;…': only the places the owner accepted");
    for (const place of places) {
      // A rerun with the same --set skips the rows that already have exactly
      // this place, so a stop halfway can be resumed with the same command.
      const { data: current } = await admin.from('courses').select('name, lat, lng').eq('id', place.id).maybeSingle();
      if (current && current.lat === place.lat && current.lng === place.lng) {
        console.log(`[already] ${current.name}: ${place.lat}, ${place.lng}`);
        continue;
      }
      const [row] = expectAffected(
        await admin
          .from('courses')
          .update({ lat: place.lat, lng: place.lng, position_source: 'osm', position_checked_at: new Date().toISOString() })
          .eq('id', place.id)
          .is('lat', null)
          .select('id, name, lat, lng, position_source'),
        `backfill ${place.id} (no course without a place has this id)`,
      );
      console.log(`[written] ${row.name}: ${row.lat}, ${row.lng} (${row.position_source})`);
    }
    return;
  }

  const { data: courses, error } = await admin.from('courses').select('id, name, lat, lng').order('name');
  if (error) throw new Error(error.message);
  const todo = courses.filter((c) => c.lat === null);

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
  const hits = rows.filter((r) => r.found);
  console.log(`\n${hits.length} av ${rows.length} baner uten sted fikk treff.`);
  if (hits.length) {
    console.log(`\n--set '${hits.map(({ course, found }) => `${course.id}:${found!.lat},${found!.lng}`).join(';')}'`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
