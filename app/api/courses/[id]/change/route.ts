import { NextResponse, type NextRequest } from 'next/server';
import { authenticatedUserId, callerScopedClient } from '@/lib/api/appAuth';
import { changeCourse, type CourseChangeFailure } from '@/lib/courses/courseChange';
import { MAX_TEE_BOXES } from '@/lib/courses/constants';
import { CourseFormRefusal, refuseCourseForm } from '@/lib/courses/courseFormState';
import { parseCourseHolesAndTees, type ParsedCourseForm } from '@/lib/courses/parseCourseForm';
import { courseFormData, readProposalPayload } from '@/lib/courses/proposalPayload';
import { isUuid } from '@/lib/url/isUuid';

// «Rett banen» from the app (#3104 B9): the same core as the web's
// /baner/[slug]/rett (`changeCourse`), so the creator of an unfixed course
// saves the change and everyone else sends a proposal every admin is told
// about. #3097 PR 4 («Legg til tee») and #3101 PR 2 (Klubbhuset) use this
// route; neither writes to the course tables itself.
//
// The body is the whole course as it should become, in the shape of the
// web's parsed form (`ParsedCourseForm`, with the ids of the saved tees that
// stay). It is turned into the form's fields and run through the web's own
// parser, so par, index, ratings and names follow one set of rules; par
// totals are the parser's.
//
// WIRE:
//   POST ParsedCourseForm & { loadedAt?: string }   (#3104 tillegg 1: the course's
//        updated_at when the form was loaded; without it the route works as before)
//     200 { mode: 'saved' } | { mode: 'proposed', teeIds: string[] }   (#3104 19.12: the new
//         tees, already usable in the player's round; an older app ignores them)
//     400 { error: 'invalid_body' | 'too_many_tees' | <parser code> | 'no_changes' | 'blocked_word' | 'text_too_long' }
//     401 { error: 'unauthorized' }
//     404 { error: 'not_found' }
//     409 { error: 'hole_count_locked' | 'course_changed' }
//     429 { error: 'rate_limited' }   PROPOSALS_PER_HOUR proposals per player
//     500 { error: 'failed' }

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const userId = await authenticatedUserId(request);
    const client = callerScopedClient(request);
    if (!userId || !client) return NextResponse.json({ error: 'unauthorized' }, { status: 401 });

    const { id } = await params;
    if (!isUuid(id)) return NextResponse.json({ error: 'not_found' }, { status: 404 });

    const body = await readJson(request);
    const course = readProposalPayload(body);
    if (!course) return NextResponse.json({ error: 'invalid_body' }, { status: 400 });
    // The parser reads MAX_TEE_BOXES rows and would drop the rest unsaid.
    if (course.teeBoxes.length > MAX_TEE_BOXES) {
      return NextResponse.json({ error: 'too_many_tees' }, { status: 400 });
    }

    let parsed: ParsedCourseForm;
    try {
      parsed = parseCourseHolesAndTees(courseFormData(course), MAX_TEE_BOXES, refuseCourseForm);
    } catch (err) {
      if (err instanceof CourseFormRefusal) return NextResponse.json({ error: err.code }, { status: 400 });
      throw err;
    }

    const loadedAt = readLoadedAt(body);
    const result = await changeCourse({ client, userId, courseId: id, parsed, loadedAt });
    if (result.ok) {
      return NextResponse.json(result.mode === 'proposed' ? { mode: result.mode, teeIds: result.teeIds } : { mode: result.mode });
    }
    return failure(result.error);
  } catch (err) {
    console.error('[api/courses/change] failed', err);
    return NextResponse.json({ error: 'failed' }, { status: 500 });
  }
}

const STATUS: Record<CourseChangeFailure, number> = {
  course_not_found: 404,
  hole_count_locked: 409,
  course_changed: 409,
  no_changes: 400,
  rate_limited: 429,
  blocked_word: 400,
  text_too_long: 400,
  too_many_tees: 400,
  db_load: 500,
  db_course: 500,
};

function failure(error: CourseChangeFailure) {
  const status = STATUS[error];
  if (status === 500) return NextResponse.json({ error: 'failed' }, { status });
  return NextResponse.json({ error: error === 'course_not_found' ? 'not_found' : error }, { status });
}

/** The optional `loadedAt`: a string, or nothing. Anything else is ignored. */
function readLoadedAt(body: unknown): string | null {
  if (typeof body !== 'object' || body === null) return null;
  const value = (body as { loadedAt?: unknown }).loadedAt;
  return typeof value === 'string' ? value : null;
}

async function readJson(request: NextRequest): Promise<unknown> {
  try {
    return await request.json();
  } catch {
    return null;
  }
}
