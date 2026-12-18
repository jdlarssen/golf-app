import type { CourseFormInitialData } from '@/app/[locale]/admin/courses/CourseForm';
import type { ParsedCourseForm } from '@/lib/courses/parseCourseForm';

const text = (v: number | null) => (v == null ? '' : String(v));

/**
 * The stored course as the course form's fields hold it (#3104 B5): numbers as
 * strings, so a controlled input keeps an unfinished entry. Same mapping as
 * the admin's edit page.
 */
export function toCourseFormInitialData(course: ParsedCourseForm): CourseFormInitialData {
  return {
    name: course.name,
    nineHoles: course.nineHoles,
    holes: course.holes.map((h) => ({
      hole_number: h.hole_number,
      par_mens: String(h.par_mens),
      par_ladies: String(h.par_ladies),
      par_juniors: String(h.par_juniors),
      stroke_index: String(h.stroke_index),
    })),
    teeBoxes: course.teeBoxes.map((t) => ({
      id: t.id ?? undefined,
      name: t.name,
      color: t.color,
      length_meters: text(t.length_meters),
      slope_mens: text(t.slope_mens),
      course_rating_mens: text(t.course_rating_mens),
      slope_ladies: text(t.slope_ladies),
      course_rating_ladies: text(t.course_rating_ladies),
      slope_juniors: text(t.slope_juniors),
      course_rating_juniors: text(t.course_rating_juniors),
    })),
  };
}
