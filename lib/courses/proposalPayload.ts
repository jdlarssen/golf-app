/**
 * The payload of a course proposal (#3104): the whole course as it would
 * become, in the shape the course form parses to (`ParsedCourseForm`), with
 * the ids of the saved tees that stay. `course_change_proposals.payload` holds
 * it, `approve_course_proposal` reads it, and the 0265 CHECK guards the top
 * level. This reads it back from JSON without trusting it: anything that is
 * not that shape is null, so a hand-written row never reaches the summary or
 * the approval as a half-course.
 *
 * Relative imports only: the app reads this file through Metro.
 */
import type { ParsedCourseForm, ParsedHole, ParsedTeeBox } from './parseCourseForm';
import { isTeeColor } from './teeColors';

const HOLE_KEYS = ['hole_number', 'par_mens', 'par_ladies', 'par_juniors', 'stroke_index'] as const;
const NULLABLE_NUMBER_KEYS = [
  'length_meters',
  'slope_mens',
  'course_rating_mens',
  'par_total_mens',
  'slope_ladies',
  'course_rating_ladies',
  'par_total_ladies',
  'slope_juniors',
  'course_rating_juniors',
  'par_total_juniors',
] as const;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function readHole(raw: unknown): ParsedHole | null {
  if (!isRecord(raw)) return null;
  if (!HOLE_KEYS.every((k) => Number.isInteger(raw[k]))) return null;
  return {
    hole_number: raw.hole_number as number,
    par_mens: raw.par_mens as number,
    par_ladies: raw.par_ladies as number,
    par_juniors: raw.par_juniors as number,
    stroke_index: raw.stroke_index as number,
  };
}

function readTee(raw: unknown): ParsedTeeBox | null {
  if (!isRecord(raw)) return null;
  const { id, name, color } = raw;
  if (id !== null && id !== undefined && typeof id !== 'string') return null;
  if (typeof name !== 'string' || name.trim() === '') return null;
  if (color !== null && color !== undefined && !isTeeColor(color)) return null;
  const numbers: Partial<Record<(typeof NULLABLE_NUMBER_KEYS)[number], number | null>> = {};
  for (const k of NULLABLE_NUMBER_KEYS) {
    const v = raw[k];
    if (v === null || v === undefined) numbers[k] = null;
    else if (typeof v === 'number' && Number.isFinite(v)) numbers[k] = v;
    else return null;
  }
  return {
    id: id ? id : null,
    name,
    color: color ?? null,
    ...(numbers as Record<(typeof NULLABLE_NUMBER_KEYS)[number], number | null>),
  };
}

export function readProposalPayload(raw: unknown): ParsedCourseForm | null {
  if (!isRecord(raw)) return null;
  const { name, nineHoles, holes, teeBoxes } = raw;
  if (typeof name !== 'string' || name.trim() === '') return null;
  if (typeof nineHoles !== 'boolean') return null;
  if (!Array.isArray(holes) || holes.length !== 18) return null;
  if (!Array.isArray(teeBoxes)) return null;
  const parsedHoles = holes.map(readHole);
  if (parsedHoles.some((h) => h === null)) return null;
  const parsedTees = teeBoxes.map(readTee);
  if (parsedTees.some((t) => t === null)) return null;
  return {
    name,
    nineHoles,
    holes: parsedHoles as ParsedHole[],
    teeBoxes: parsedTees as ParsedTeeBox[],
  };
}
