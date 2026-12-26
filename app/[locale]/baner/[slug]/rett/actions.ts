'use server';

import { redirect } from '@/i18n/navigation';
import { getLocale } from 'next-intl/server';
import { revalidatePath } from '@/lib/i18n/revalidateLocalePath';
import { getServerClient } from '@/lib/supabase/server';
import { MAX_TEE_BOXES } from '@/lib/courses/constants';
import { parseCourseHolesAndTees, type ParsedCourseForm } from '@/lib/courses/parseCourseForm';
import {
  CourseFormRefusal,
  refuseCourseForm,
  type CourseFormState,
} from '@/lib/courses/courseFormState';
import { changeCourse } from '@/lib/courses/courseChange';
import { safeInternalPath } from '@/lib/url/safeInternalPath';

/**
 * «Lagre» / «Send forslaget» on /baner/[slug]/rett (#3104 B5). The core
 * (`changeCourse`) decides whether the change is saved or becomes a proposal,
 * from the course as it is when the form is sent. A refused change comes back
 * as `{ error }`, so the form keeps what was typed. Success lands on the page's
 * receipt, with `next` kept so the wizard is one tap away.
 */
export async function changeCourseAction(
  courseId: string,
  slug: string,
  next: string | null,
  // #3104 tillegg 1: the course's updated_at when the page was drawn.
  loadedAt: string | null,
  _prev: CourseFormState,
  formData: FormData,
): Promise<CourseFormState> {
  const locale = await getLocale();
  const supabase = await getServerClient();
  // Server actions can be called directly; the page's gate is not enough.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect({ href: '/login', locale });

  let parsed: ParsedCourseForm;
  try {
    parsed = parseCourseHolesAndTees(formData, MAX_TEE_BOXES, refuseCourseForm);
  } catch (err) {
    if (err instanceof CourseFormRefusal) return { error: err.code };
    throw err;
  }

  const result = await changeCourse({ client: supabase, userId: user.id, courseId, parsed, loadedAt });
  if (!result.ok) {
    // too_many_tees: the form holds MAX_TEE_BOXES, so only tees kept from the
    // pending proposal (#3104 19.12) can tip it over; rare enough for the
    // general message.
    return {
      error: result.error === 'course_not_found' || result.error === 'too_many_tees' ? 'db_course' : result.error,
    };
  }

  // Empties what the browser's «back» reads, so the form gets the new values.
  revalidatePath(`/baner/${slug}/rett`);
  const safeNext = safeInternalPath(next);
  const query = new URLSearchParams({ status: result.mode });
  if (safeNext) query.set('next', safeNext);
  redirect({ href: `/baner/${encodeURIComponent(slug)}/rett?${query.toString()}`, locale });
}
