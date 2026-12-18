/**
 * What a course proposal changes, in a few lines for the admin (#3104 B6).
 * `summarizeCourseChange(before, after)` compares the course as it is with
 * the course as the proposal would make it and returns one entry per change,
 * in a fixed order: name, hole count, tees (new, changed, removed), holes.
 * The card shows the first three and «+ N endringer til»; the words come from
 * the message catalogs, so this file only says what changed.
 *
 * `holesChanged` is true when par or index of any hole changes: finished
 * rounds read the holes live (`course_holes`), so those rounds get new points
 * on the leaderboard, and the card says so.
 *
 * Relative imports only: the app reads this file through Metro.
 */
import type { ParsedCourseForm, ParsedHole, ParsedTeeBox } from './parseCourseForm';

export type Gender = 'mens' | 'ladies' | 'juniors';

/** The tee's ratings that are filled in, men first. */
export type TeeRatingLine = { gender: Gender; slope: number; courseRating: number };

export type CourseChange =
  | { kind: 'name'; from: string; to: string }
  | { kind: 'holeCount'; nineHoles: boolean }
  | { kind: 'teeAdded'; name: string; ratings: TeeRatingLine[] }
  | { kind: 'teeChanged'; name: string; ratings: TeeRatingLine[] }
  | { kind: 'teeRemoved'; name: string }
  | { kind: 'par'; hole: number; gender: Gender; from: number; to: number }
  | { kind: 'index'; hole: number; from: number; to: number };

export type CourseChangeSummary = {
  changes: CourseChange[];
  holesChanged: boolean;
};

/** How many changes the card names before «+ N endringer til». */
export const SHOWN_CHANGES = 3;

const GENDERS: Gender[] = ['mens', 'ladies', 'juniors'];

const TEE_FIELDS = [
  'name',
  'color',
  'length_meters',
  'slope_mens',
  'course_rating_mens',
  'slope_ladies',
  'course_rating_ladies',
  'slope_juniors',
  'course_rating_juniors',
] as const satisfies ReadonlyArray<keyof ParsedTeeBox>;

export function teeRatingLines(tee: ParsedTeeBox): TeeRatingLine[] {
  const lines: TeeRatingLine[] = [];
  for (const gender of GENDERS) {
    const slope = tee[`slope_${gender}`];
    const courseRating = tee[`course_rating_${gender}`];
    if (slope != null && courseRating != null) lines.push({ gender, slope, courseRating });
  }
  return lines;
}

function holeChanges(before: ParsedCourseForm, after: ParsedCourseForm): CourseChange[] {
  const out: CourseChange[] = [];
  const beforeByNumber = new Map<number, ParsedHole>(before.holes.map((h) => [h.hole_number, h]));
  // A 9-hole course repeats the par of 1–9 on 10–18; one line per hole typed.
  const parHoles = after.nineHoles ? 9 : 18;
  for (const hole of after.holes) {
    const old = beforeByNumber.get(hole.hole_number);
    if (!old) continue;
    if (hole.hole_number <= parHoles) {
      for (const gender of GENDERS) {
        const from = old[`par_${gender}`];
        const to = hole[`par_${gender}`];
        if (from !== to) out.push({ kind: 'par', hole: hole.hole_number, gender, from, to });
      }
    }
    if (old.stroke_index !== hole.stroke_index) {
      out.push({ kind: 'index', hole: hole.hole_number, from: old.stroke_index, to: hole.stroke_index });
    }
  }
  return out;
}

function teeChanges(before: ParsedCourseForm, after: ParsedCourseForm): CourseChange[] {
  const added: CourseChange[] = [];
  const changed: CourseChange[] = [];
  const beforeById = new Map(before.teeBoxes.filter((t) => t.id).map((t) => [t.id!, t]));
  const keptIds = new Set<string>();
  for (const tee of after.teeBoxes) {
    const old = tee.id ? beforeById.get(tee.id) : undefined;
    if (!old) {
      added.push({ kind: 'teeAdded', name: tee.name, ratings: teeRatingLines(tee) });
      continue;
    }
    keptIds.add(old.id!);
    if (TEE_FIELDS.some((f) => old[f] !== tee[f])) {
      changed.push({ kind: 'teeChanged', name: tee.name, ratings: teeRatingLines(tee) });
    }
  }
  const removed: CourseChange[] = before.teeBoxes
    .filter((t) => t.id && !keptIds.has(t.id))
    .map((t) => ({ kind: 'teeRemoved', name: t.name }));
  return [...added, ...changed, ...removed];
}

export function summarizeCourseChange(
  before: ParsedCourseForm,
  after: ParsedCourseForm,
): CourseChangeSummary {
  const changes: CourseChange[] = [];
  if (before.name !== after.name) changes.push({ kind: 'name', from: before.name, to: after.name });
  if (before.nineHoles !== after.nineHoles) {
    changes.push({ kind: 'holeCount', nineHoles: after.nineHoles });
  }
  changes.push(...teeChanges(before, after));
  const holes = holeChanges(before, after);
  changes.push(...holes);
  return { changes, holesChanged: holes.length > 0 || before.nineHoles !== after.nineHoles };
}
