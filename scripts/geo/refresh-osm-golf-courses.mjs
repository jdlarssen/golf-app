#!/usr/bin/env node
/**
 * Refresh the list of Norway's golf courses from OpenStreetMap (#2464).
 *
 *   node scripts/geo/refresh-osm-golf-courses.mjs
 *
 * One Overpass query for every named `leisure=golf_course` in Norway, written
 * to lib/geo/osmGolfCoursesNo.json as `{ name, lat, lng }` with the centre
 * rounded to 4 decimals. Indoor courses (`indoor=yes`) and simulators (a name
 * with «simulator») are left out. lib/geo/geocodeCourse.ts reads the list
 * before it asks Nominatim.
 *
 * A person runs this by hand when the list is to be refreshed. The public
 * Overpass server is made for tools a person runs, not for automatic calls,
 * so nothing in the app or in CI calls it. The data is ODbL
 * (lib/geo/osmGolfCoursesNo.LICENSE).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'lib/geo/osmGolfCoursesNo.json');
const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';

const { version } = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
const USER_AGENT = `Torny/${version} https://tornygolf.no`;

const QUERY = `[out:json][timeout:60];
area["ISO3166-1"="NO"][admin_level=2]->.no;
nwr["leisure"="golf_course"]["name"](area.no);
out center tags;`;

const round4 = (n) => Math.round(n * 1e4) / 1e4;

const res = await fetch(OVERPASS_URL, {
  method: 'POST',
  headers: { 'User-Agent': USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
  body: `data=${encodeURIComponent(QUERY)}`,
});
if (!res.ok) {
  console.error(`Overpass answered ${res.status}`);
  process.exit(1);
}
const { elements } = await res.json();

const courses = elements
  .filter((e) => e.tags?.name && e.tags.indoor !== 'yes' && !/simulator/i.test(e.tags.name))
  .map((e) => {
    const lat = e.lat ?? e.center?.lat;
    const lng = e.lon ?? e.center?.lon;
    return { name: e.tags.name.trim(), lat: round4(lat), lng: round4(lng) };
  })
  .filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lng))
  .sort((a, b) => a.name.localeCompare(b.name, 'nb') || a.lat - b.lat);

// One course per line, so a refresh reads as a short diff.
writeFileSync(OUT, `[\n${courses.map((c) => JSON.stringify(c)).join(',\n')}\n]\n`);
console.log(`${courses.length} courses written to ${path.relative(ROOT, OUT)}`);
