// native/app/src/data/courseChange.ts
// #3097 PR 4: «Legg til tee» på «Hvor og når?» (kontrakt-tillegg 18.12).
// #3101 PR 2: «Rett banen» fra Klubbhuset, hele skjemaet gjennom samme rute.
//
// **Appen skriver aldri til banetabellene.** Den som la inn en ufast bane retter
// den selv, alle andre sender et forslag som admin godkjenner (#3104). Valget
// tas på serveren av `POST /api/courses/{id}/change` (#3104 PR 2), som også
// varsler admin. Et forslag skrevet rett i databasen fra telefonen ville ikke
// gitt noe varsel, så appen spør ruta og skriver ingenting selv.
//
// **Ruta tar hele banen**, slik den skal bli: navn, hullene og alle tee-ene som
// står, med id-ene (`ParsedCourseForm`). En tee som mangler i kroppen, fjernes.
// Derfor leses banen fersk rett før kallet, og den nye teen legges til på
// slutten; ingenting annet endres.
//
// **Wire-kontrakten er frosset** i ruta (#3104 PR 2). Typene her er appens egne,
// så appen kompilerer uten rutas kode:
//   POST /api/courses/{id}/change  ParsedCourseForm
//     200 { mode: 'saved' } | { mode: 'proposed', teeIds: string[] }
//       `teeIds` (#3104 19.12): de nye tee-ene i forslaget. De finnes alt, og runden
//       du lager kan bruke dem; admin godkjenner dem for alle andre.
//     400 { error: 'invalid_body' | <parserkode> | 'no_changes' | 'blocked_word' | 'text_too_long' }
//     401 { error: 'unauthorized' } · 404 { error: 'not_found' }
//     409 { error: 'hole_count_locked' | 'course_changed' } · 429 { error: 'rate_limited' } · 500 { error: 'failed' }
//   `loadedAt` (valgfri, #3104 tillegg 1): banens `updated_at` da skjemaet ble lest. Er
//   banen endret siden, svarer ruta 409 `course_changed` og lagrer ingenting.
//
// Vakt-rekkefølgen (nett → adresse → token → kall) er `webApi.ts` sin. Ingen
// bruker-tekst her: `whereWhenCopy.ts` eier setningene.
import { courseEditMode, proposeReason, type CourseEditMode } from '../../../../lib/courses/courseAccess';
import { parseGenderRating, parseLengthMeters } from '../../../../lib/courses/coursePayload';
import type { ParsedCourseForm, ParsedTeeBox } from '../../../../lib/courses/parseCourseForm';
import { isTeeColor } from '../../../../lib/courses/teeColors';
import type { TeeDraft } from '../lib/courseDraft';
import { supabase } from '../supabase';
import { callWebRoute, type WebApiFailure } from './webApi';

/** Hva ruta gjorde: lagret endringen, eller sendte et forslag til admin. */
export type CourseChangeMode = 'saved' | 'proposed';

/**
 * Hvorfor teen ikke kom inn. De fire første er appens egen tilstand
 * ({@link WebApiFailure}); `read_failed` er lesingen av banen før kallet; resten
 * er rutas `error` med wire-stavemåten. En parserkode fra ruta blir `invalid`.
 */
export type CourseChangeFailure =
  | WebApiFailure
  | 'read_failed'
  | 'invalid'
  | 'no_changes'
  | 'blocked_word'
  | 'text_too_long'
  | 'not_found'
  | 'hole_count_locked'
  /** #3104 tillegg 1: banen er endret etter at skjemaet ble lest. */
  | 'course_changed'
  | 'rate_limited'
  | 'failed';

export type CourseChangeResult =
  /** `teeId` (#3104 19.12): den nye teen i et forslag, eller `null` når ruta ikke sa det. */
  | { ok: true; mode: CourseChangeMode; teeId?: string | null }
  | { ok: false; reason: CourseChangeFailure };

const TEE_SELECT =
  'id, name, color, length_meters, slope_mens, course_rating_mens, par_total_mens, slope_ladies, course_rating_ladies, par_total_ladies, slope_juniors, course_rating_juniors, par_total_juniors';

/**
 * Banen slik alle ser den, i rutas form. Samme utvalg som serverens
 * `loadCourseLayout`: aktive, vanlige tee-er (en foreslått tee hører til forslaget
 * sitt, #3104 19.12), alle 18 hullrader (også en 9-hullsbane har
 * 18). `courses`, `course_holes` og `tee_boxes` er åpne lesinger.
 *
 * @throws {Error} når en av lesingene feiler eller banen ikke finnes.
 */
export async function fetchCourseLayout(courseId: string): Promise<ParsedCourseForm> {
  const [course, holes, tees] = await Promise.all([
    supabase.from('courses').select('name, nine_holes').eq('id', courseId).maybeSingle(),
    supabase
      .from('course_holes')
      .select('hole_number, par_mens, par_ladies, par_juniors, stroke_index')
      .eq('course_id', courseId)
      .order('hole_number'),
    supabase
      .from('tee_boxes')
      .select(TEE_SELECT)
      .eq('course_id', courseId)
      .is('archived_at', null)
      .is('proposed_at', null)
      .order('name'),
  ]);
  if (course.error || holes.error || tees.error) {
    throw new Error(`fetchCourseLayout: ${(course.error ?? holes.error ?? tees.error)!.message}`);
  }
  if (!course.data) throw new Error('fetchCourseLayout: course not found');
  return {
    name: course.data.name,
    nineHoles: course.data.nine_holes,
    holes: holes.data ?? [],
    teeBoxes: (tees.data ?? []).map((tee) => ({
      ...tee,
      color: isTeeColor(tee.color) ? tee.color : null,
    })),
  };
}

/** Komma er det telefonen gir på norsk. */
const toDecimal = (value: string) => value.trim().replace(',', '.');

/**
 * Teen fra skjemaet som tall. Grensene er de delte (`parseGenderRating`,
 * `parseLengthMeters`); skjemaet har alt stoppet tall utenfor dem
 * (`teeDraftProblem`). Par-summene regner ruta selv.
 */
export function teeDraftToParsed(tee: TeeDraft): ParsedTeeBox {
  const rating = (gender: 'mens' | 'ladies' | 'juniors') =>
    parseGenderRating(tee[`slope_${gender}`], toDecimal(tee[`course_rating_${gender}`]));
  const mens = rating('mens');
  const ladies = rating('ladies');
  const juniors = rating('juniors');
  return {
    id: null,
    name: tee.name.trim(),
    color: tee.color,
    length_meters: tee.length_meters.trim() === '' ? null : parseLengthMeters(tee.length_meters),
    slope_mens: mens.slope,
    course_rating_mens: mens.course_rating,
    par_total_mens: null,
    slope_ladies: ladies.slope,
    course_rating_ladies: ladies.course_rating,
    par_total_ladies: null,
    slope_juniors: juniors.slope,
    course_rating_juniors: juniors.course_rating,
    par_total_juniors: null,
  };
}

const KNOWN_400 = ['no_changes', 'blocked_word', 'text_too_long'] as const;

/** Rutas svar som et typet utfall. Et 200 uten en `mode` vi kjenner, er en feil (fail-closed). */
export function readCourseChangeResponse(status: number, body: Record<string, unknown>): CourseChangeResult {
  if (status === 200) {
    if (body.mode === 'saved') return { ok: true, mode: 'saved' };
    if (body.mode !== 'proposed') return { ok: false, reason: 'failed' };
    const first = Array.isArray(body.teeIds) ? body.teeIds[0] : undefined;
    return { ok: true, mode: 'proposed', teeId: typeof first === 'string' ? first : null };
  }
  if (status === 400) {
    const code = body.error;
    return {
      ok: false,
      reason: (KNOWN_400 as readonly unknown[]).includes(code) ? (code as (typeof KNOWN_400)[number]) : 'invalid',
    };
  }
  if (status === 401) return { ok: false, reason: 'unauthorized' };
  if (status === 404) return { ok: false, reason: 'not_found' };
  if (status === 409) {
    return { ok: false, reason: body.error === 'course_changed' ? 'course_changed' : 'hole_count_locked' };
  }
  if (status === 429) return { ok: false, reason: 'rate_limited' };
  return { ok: false, reason: 'failed' };
}

/**
 * Legg teen til banen gjennom ruta. Serveren avgjør om den lagres med en gang
 * eller blir et forslag til admin, og svaret sier hvilket.
 */
export async function addTeeToCourse(courseId: string, tee: TeeDraft): Promise<CourseChangeResult> {
  let course: ParsedCourseForm;
  try {
    course = await fetchCourseLayout(courseId);
  } catch (err) {
    console.error('[courseChange] lesingen av banen feilet', err);
    return { ok: false, reason: 'read_failed' };
  }
  return saveCourseChange(courseId, { ...course, teeBoxes: [...course.teeBoxes, teeDraftToParsed(tee)] });
}

/**
 * #3101 PR 2: banen slik «Rett banen» åpner den, og hvilke ord skjermen skal ha.
 * `mode` er bare for ordene: serveren avgjør selv når skjemaet sendes
 * (`changeCourse`), med samme regel (`courseEditMode`, tvillingen i 0265).
 * `pendingSince` er når ditt ventende forslag på banen kom, eller `null`.
 */
export type CourseForChange = {
  layout: ParsedCourseForm;
  mode: CourseEditMode;
  pendingSince: string | null;
  /** Admin retter en bane hen ikke la inn selv (eller som er fast): direkte, men ikke «Du la inn …». */
  asAdmin: boolean;
  /** Hvorfor det blir et forslag: banen er fast, eller noen andre la den inn (#3104 tillegg 1). */
  reason: 'fixed' | 'not_yours';
  /** Banens `updated_at` da den ble lest; sendes med, så ruta nekter et skjema som er gått ut. */
  loadedAt: string;
};

/**
 * Banen, hvem som kan rette den, og ditt ventende forslag. Samme lesinger som
 * nettets `/baner/[slug]/rett`. `null`: banen finnes ikke.
 *
 * @throws {Error} når en av lesingene feiler.
 */
export async function fetchCourseForChange(courseId: string, userId: string): Promise<CourseForChange | null> {
  const access = await readCourseAccess(courseId, userId);
  if (!access) return null;
  const layout = await fetchCourseLayout(courseId);
  return { layout, ...access };
}

/**
 * Tilgangen og ditt ventende forslag, uten banens hull og tee-er. `null`: banen
 * finnes ikke. Delt av «Rett banen» og «Legg til tee», så de sier det samme.
 */
async function readCourseAccess(courseId: string, userId: string): Promise<Omit<CourseForChange, 'layout'> | null> {
  const [course, viewer, pending] = await Promise.all([
    supabase.from('courses').select('created_by, fixed_at, updated_at').eq('id', courseId).maybeSingle(),
    supabase.from('users').select('is_admin').eq('id', userId).maybeSingle(),
    // RLS: egne forslag og admin (0265). Det ventende er høyst ett per bane og spiller.
    supabase
      .from('course_change_proposals')
      .select('created_at')
      .eq('course_id', courseId)
      .eq('proposed_by', userId)
      .eq('status', 'pending')
      .maybeSingle(),
  ]);
  const failed = course.error ?? viewer.error ?? pending.error;
  if (failed) throw new Error(`fetchCourseForChange: ${failed.message}`);
  if (!course.data) return null;
  const access = { createdBy: course.data.created_by, fixedAt: course.data.fixed_at };
  const mode = courseEditMode(access, { userId, isAdmin: viewer.data?.is_admin === true });
  const asAdmin = mode === 'direct' && courseEditMode(access, { userId, isAdmin: false }) === 'propose';
  return {
    mode,
    asAdmin,
    reason: proposeReason(access),
    loadedAt: course.data.updated_at,
    pendingSince: mode === 'propose' ? (pending.data?.created_at ?? null) : null,
  };
}

/**
 * K14-2 (#3097 tillegg 4): når ditt ventende forslag på banen kom, eller `null`.
 * «Legg til tee» bygger et helt nytt forslag, og ruta sletter det gamle før det
 * nye lagres. Arket sier det med samme tekst som «Rett banen» når det finnes ett.
 *
 * @throws {Error} når en av lesingene feiler.
 */
export async function fetchPendingProposalSince(courseId: string, userId: string): Promise<string | null> {
  return (await readCourseAccess(courseId, userId))?.pendingSince ?? null;
}

/**
 * Hele banen slik den skal bli, fra «Rett banen». Serveren lagrer den eller lager
 * et forslag til admin, og svaret sier hvilket.
 */
export async function saveCourseChange(
  courseId: string,
  course: ParsedCourseForm,
  loadedAt?: string,
): Promise<CourseChangeResult> {
  const body = loadedAt ? { ...course, loadedAt } : course;
  const call = await callWebRoute(`/api/courses/${encodeURIComponent(courseId)}/change`, 'POST', body);
  if (!call.ok) return call;
  return readCourseChangeResponse(call.status, call.body);
}
